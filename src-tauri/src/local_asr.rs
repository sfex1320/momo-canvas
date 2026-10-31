//! 本地语音识别：官方引擎与模型校验下载、有限扫描、单任务离线转写。
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::{HashMap, HashSet},
    fs::{self, File},
    io::{Read, Write},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, LazyLock, Mutex,
    },
    time::{Duration, Instant},
};
use tauri::{ipc::Channel, Manager};

const ENGINE_URL: &str =
    "https://github.com/ggml-org/whisper.cpp/releases/download/v1.8.3/whisper-bin-x64.zip";
const ENGINE_HASH: &str = "d824b1e37599f882b396e73f1ee0bfd5d0529f700314c48311dcbd00b803321d";
const ENGINE_BYTES: u64 = 3968674;
static TASKS: LazyLock<Mutex<HashMap<String, Arc<AtomicBool>>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));
static SHUTTING_DOWN: AtomicBool = AtomicBool::new(false);
static CHILDREN: LazyLock<Mutex<HashMap<String, Arc<Mutex<std::process::Child>>>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));
static REGISTRY: Mutex<()> = Mutex::new(());
static INSTALL: Mutex<()> = Mutex::new(());
static RECOGNIZE: Mutex<()> = Mutex::new(());

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Preset {
    id: &'static str,
    name: &'static str,
    file: &'static str,
    bytes: u64,
    sha256: &'static str,
    note: &'static str,
}
fn presets() -> Vec<Preset> {
    vec![
        Preset {
            id: "whisper-tiny",
            name: "Whisper Tiny · 轻量",
            file: "ggml-tiny.bin",
            bytes: 77691713,
            sha256: "be07e048e1e599ad46341c8d2a135645097a538221678b7acdd1b1919c6e1b21",
            note: "约 78 MB，速度优先，适合短句；中英文",
        },
        Preset {
            id: "whisper-base",
            name: "Whisper Base · 均衡",
            file: "ggml-base.bin",
            bytes: 147951465,
            sha256: "60ed5bc3dd14eea856493d334349b405782ddcaf0028d4b5df4088345fba2efe",
            note: "约 148 MB，默认推荐；中英文",
        },
        Preset {
            id: "whisper-small",
            name: "Whisper Small · 精度优先",
            file: "ggml-small.bin",
            bytes: 487601967,
            sha256: "1be3a9b2063867b937e64e2ec7483364a79917e157fa98c5d94b5c1fffea987b",
            note: "约 488 MB，内存与识别耗时更高；中英文",
        },
    ]
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Model {
    id: String,
    name: String,
    path: String,
    #[serde(default)]
    ready: bool,
}
#[derive(Default, Serialize, Deserialize)]
struct Registry {
    #[serde(default)]
    version: u8,
    executable: Option<String>,
    #[serde(default)]
    models: Vec<Model>,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    root: String,
    executable: Option<String>,
    engine_ready: bool,
    models: Vec<Model>,
    presets: Vec<Preset>,
}
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Progress {
    stage: String,
    received: u64,
    total: u64,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Candidate {
    kind: String,
    path: String,
}
#[derive(Default, Serialize)]
pub struct Scan {
    candidates: Vec<Candidate>,
    truncated: bool,
}

fn root(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map(|p| p.join("local-asr"))
        .map_err(|e| e.to_string())
}
fn load(root: &Path) -> Result<Registry, String> {
    match fs::read(root.join("registry.json")) {
        Ok(data) => {
            serde_json::from_slice(&data).map_err(|e| format!("本地 ASR 配置读取失败：{e}"))
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Registry::default()),
        Err(e) => Err(format!("本地 ASR 配置读取失败：{e}")),
    }
}
fn save(root: &Path, registry: &Registry) -> Result<(), String> {
    fs::create_dir_all(root).map_err(|e| e.to_string())?;
    let tmp = root.join("registry.json.tmp");
    let bytes = serde_json::to_vec_pretty(registry).map_err(|e| e.to_string())?;
    let mut file = File::create(&tmp).map_err(|e| e.to_string())?;
    file.write_all(&bytes)
        .and_then(|_| file.sync_all())
        .map_err(|e| e.to_string())?;
    drop(file);
    fs::rename(tmp, root.join("registry.json")).map_err(|e| e.to_string())
}
fn valid_model(path: &Path) -> bool {
    let mut header = [0u8; 8];
    let Ok(mut file) = File::open(path) else {
        return false;
    };
    if file.metadata().map(|m| m.len() < 1_000_000).unwrap_or(true)
        || file.read_exact(&mut header).is_err()
    {
        return false;
    }
    u32::from_le_bytes(header[..4].try_into().unwrap()) == 0x67676d6c
        && (50000..60000).contains(&u32::from_le_bytes(header[4..].try_into().unwrap()))
}
fn valid_engine(path: &Path) -> bool {
    path.is_file()
        && path
            .file_name()
            .is_some_and(|n| n.to_string_lossy().eq_ignore_ascii_case("whisper-cli.exe"))
}
fn probe_engine(path: &Path) -> bool {
    if !valid_engine(path) {
        return false;
    }
    let mut command = Command::new(path);
    command
        .arg("--help")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    if let Some(parent) = path.parent() {
        command.current_dir(parent);
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
    probe_process(&CHILDREN, &SHUTTING_DOWN, Duration::from_secs(5), || command.spawn())
}
// 与转写共用退出登记门；内部ID含冒号，不与允许的外部转写task_id重合。
fn probe_process(
    children: &crate::owned_process_cleanup::Registry,
    closing: &AtomicBool,
    limit: Duration,
    spawn: impl FnOnce() -> std::io::Result<std::process::Child>,
) -> bool {
    static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let id = format!("asr-probe::{}", NEXT.fetch_add(1, Ordering::Relaxed));
    let Ok(child) = crate::owned_process_cleanup::spawn_registered(children, closing, id.clone(), spawn) else {
        return false;
    };
    let deadline = Instant::now() + limit;
    let ready = loop {
        if closing.load(Ordering::Acquire) { break false; }
        match child.try_lock() {
            Ok(mut process) => match process.try_wait() {
                Ok(Some(exit)) => break exit.success(),
                Err(_) => break false,
                Ok(None) => {},
            },
            Err(std::sync::TryLockError::Poisoned(_)) => break false,
            Err(std::sync::TryLockError::WouldBlock) => {},
        }
        if Instant::now() >= deadline { break false; }
        std::thread::sleep(Duration::from_millis(30).min(deadline.saturating_duration_since(Instant::now())));
    };
    let cleanup = crate::owned_process_cleanup::stop_child(&child, crate::owned_process_cleanup::CLEANUP_LIMIT);
    if cleanup.complete() {
        if let Ok(mut entries) = children.try_lock() {
            if entries.get(&id).is_some_and(|entry| Arc::ptr_eq(entry, &child)) { entries.remove(&id); }
        }
    } else {
        crate::runtime_log::record(&format!("ASR探针回收未确认 {cleanup:?}"));
    }
    ready && cleanup.complete() && !closing.load(Ordering::Acquire)
}

fn status(root: &Path) -> Result<Status, String> {
    fs::create_dir_all(root).map_err(|e| format!("无法创建本地 ASR 配置目录：{e}"))?;
    let mut registry = load(root)?;
    // 固定目录已安装的官方引擎可直接复用，手动绑定的引擎优先。
    let installed = root.join("runtime/v1.8.3/Release/whisper-cli.exe");
    if registry.executable.is_none() && valid_engine(&installed) {
        registry.executable = Some(installed.to_string_lossy().into());
    }
    let engine_ready = registry
        .executable
        .as_ref()
        .is_some_and(|p| probe_engine(Path::new(p)));
    for model in &mut registry.models {
        model.ready = engine_ready && valid_model(Path::new(&model.path));
    }
    Ok(Status {
        root: root.to_string_lossy().into(),
        executable: registry.executable,
        engine_ready,
        models: registry.models,
        presets: presets(),
    })
}
fn bind(
    root: &Path,
    model_path: Option<String>,
    executable: Option<String>,
) -> Result<Status, String> {
    let _guard = REGISTRY.lock().map_err(|_| "本地配置锁不可用")?;
    let mut registry = load(root)?;
    if let Some(exe) = executable {
        let p = fs::canonicalize(exe).map_err(|_| "找不到选择的识别引擎")?;
        if !probe_engine(&p) {
            return Err("识别引擎不能正常运行，请选择 whisper-cli.exe 并保留同目录 DLL".into());
        }
        registry.executable = Some(p.to_string_lossy().into());
    }
    if let Some(path) = model_path {
        let p = fs::canonicalize(path).map_err(|_| "找不到选择的模型")?;
        if !valid_model(&p) {
            return Err("文件不是有效的 whisper.cpp GGML 语音模型，请选择 ggml-*.bin".into());
        }
        let path = p.to_string_lossy().into_owned();
        if !registry
            .models
            .iter()
            .any(|m| m.path.eq_ignore_ascii_case(&path))
        {
            let filename = p.file_name().unwrap_or_default().to_string_lossy();
            let preset = presets().into_iter().find(|v| v.file == filename);
            let mut id = format!(
                "import-{:x}",
                Sha256::digest(path.to_lowercase().as_bytes())
            );
            let name = preset
                .as_ref()
                .map(|v| v.name.to_string())
                .unwrap_or_else(|| filename.to_string());
            if let Some(preset) = preset {
                if !registry.models.iter().any(|m| m.id == preset.id) {
                    id = preset.id.into();
                }
            }
            registry.models.push(Model {
                id,
                name,
                path,
                ready: false,
            });
        }
    }
    registry.version = 1;
    save(root, &registry)?;
    status(root)
}

struct Task {
    id: String,
    cancelled: Arc<AtomicBool>,
}
impl Task {
    fn start(id: String) -> Result<Self, String> {
        if SHUTTING_DOWN.load(Ordering::Acquire) { return Err("应用正在退出，未启动新的本地语音任务".into()); }
        if id.len() > 80
            || id.is_empty()
            || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
        {
            return Err("无效的识别任务编号".into());
        }
        let mut tasks = TASKS.lock().map_err(|_| "任务锁不可用")?;
        if tasks.get(&id).is_some_and(|flag| !flag.load(Ordering::Relaxed)) { return Err("同ID本地语音任务仍在执行".into()); }
        let cancelled = tasks
            .entry(id.clone())
            .or_insert_with(|| Arc::new(AtomicBool::new(false)))
            .clone();
        Ok(Self { id, cancelled })
    }
    fn check(&self) -> Result<(), String> {
        if SHUTTING_DOWN.load(Ordering::Acquire) || self.cancelled.load(Ordering::Relaxed) {
            Err("已取消本地语音任务".into())
        } else {
            Ok(())
        }
    }
}
impl Drop for Task {
    fn drop(&mut self) {
        if let Ok(mut tasks) = TASKS.lock() {
            tasks.remove(&self.id);
        }
    }
}
pub fn stop_all() {
    SHUTTING_DOWN.store(true, Ordering::Release);
    if let Ok(tasks) = TASKS.try_lock() {
        for flag in tasks.values() { flag.store(true, Ordering::Relaxed); }
    } else { crate::runtime_log::record("本地识别退出：任务表忙，继续回收已登记子进程"); }
    let report = crate::owned_process_cleanup::stop_registered(&CHILDREN, crate::owned_process_cleanup::CLEANUP_LIMIT);
    crate::runtime_log::record(&format!("本地识别退出回收 {report:?}"));
}
#[tauri::command]
pub fn local_asr_cancel(task_id: String) {
    if let Ok(mut tasks) = TASKS.lock() {
        if let Some(flag) = tasks.get(&task_id) {
            flag.store(true, Ordering::Relaxed);
        }
        // 取消可能比工作线程登记更早到达；有界保留这类取消信号。
        else if tasks.len() < 64 && task_id.len() <= 80 {
            tasks.insert(task_id, Arc::new(AtomicBool::new(true)));
        }
    }
}
#[tauri::command]
pub async fn local_asr_status(app: tauri::AppHandle) -> Result<Status, String> {
    let root = root(&app)?;
    tauri::async_runtime::spawn_blocking(move || status(&root))
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
pub async fn local_asr_bind(
    app: tauri::AppHandle,
    model_path: Option<String>,
    executable: Option<String>,
) -> Result<Status, String> {
    let root = root(&app)?;
    tauri::async_runtime::spawn_blocking(move || bind(&root, model_path, executable))
        .await
        .map_err(|e| e.to_string())?
}

fn skip_link(meta: &fs::Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if meta.file_attributes() & 0x400 != 0 {
            return true;
        }
    }
    meta.file_type().is_symlink()
}
fn scan_roots(roots: Vec<PathBuf>) -> Scan {
    let mut result = Scan::default();
    let mut stack: Vec<_> = roots.into_iter().map(|p| (p, 0)).collect();
    let mut visited = HashSet::new();
    let mut count = 0;
    while let Some((dir, depth)) = stack.pop() {
        if depth > 5 {
            result.truncated = true;
            continue;
        }
        let Ok(meta) = fs::symlink_metadata(&dir) else {
            continue;
        };
        if skip_link(&meta) {
            continue;
        }
        let Ok(canonical) = fs::canonicalize(&dir) else {
            continue;
        };
        if !visited.insert(canonical) {
            continue;
        }
        let Ok(entries) = fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            count += 1;
            if count > 8000 {
                result.truncated = true;
                return result;
            }
            let path = entry.path();
            let Ok(meta) = fs::symlink_metadata(&path) else {
                continue;
            };
            if skip_link(&meta) {
                continue;
            }
            if meta.is_dir() {
                let name = entry.file_name().to_string_lossy().to_lowercase();
                if ![
                    "node_modules",
                    ".git",
                    "target",
                    "$recycle.bin",
                    "windows",
                    "venv",
                    ".venv",
                ]
                .contains(&name.as_str())
                {
                    stack.push((path, depth + 1));
                }
            } else {
                let name = entry.file_name().to_string_lossy().to_lowercase();
                let kind = if name == "whisper-cli.exe" {
                    "engine"
                } else if name.starts_with("ggml-") && name.ends_with(".bin") && valid_model(&path)
                {
                    "model"
                } else {
                    continue;
                };
                result.candidates.push(Candidate {
                    kind: kind.into(),
                    path: path.to_string_lossy().into(),
                });
                if result.candidates.len() >= 100 {
                    result.truncated = true;
                    return result;
                }
            }
        }
    }
    result.candidates.sort_by(|a, b| a.path.cmp(&b.path));
    result
}
#[tauri::command]
pub async fn local_asr_scan(
    app: tauri::AppHandle,
    directory: Option<String>,
) -> Result<Scan, String> {
    let mut roots = vec![root(&app)?];
    if let Some(dir) = directory {
        let path = PathBuf::from(dir);
        if !path.is_dir() || path.parent().is_none() {
            return Err("请选择存放模型的文件夹，不要选择整个磁盘".into());
        }
        roots = vec![path];
    } else if let Some(home) = std::env::var_os("USERPROFILE") {
        roots.extend(
            ["Downloads", "Documents/models", "models", ".cache/whisper"]
                .map(|s| PathBuf::from(&home).join(s)),
        );
    }
    Ok(
        tauri::async_runtime::spawn_blocking(move || scan_roots(roots))
            .await
            .map_err(|e| e.to_string())?,
    )
}

fn verify(path: &Path, size: u64, hash: &str, task: &Task) -> Result<bool, String> {
    let Ok(mut file) = File::open(path) else {
        return Ok(false);
    };
    if file.metadata().map_err(|e| e.to_string())?.len() != size {
        return Ok(false);
    }
    let mut digest = Sha256::new();
    let mut buffer = [0u8; 128 * 1024];
    loop {
        task.check()?;
        let n = file.read(&mut buffer).map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        digest.update(&buffer[..n]);
    }
    Ok(format!("{:x}", digest.finalize()) == hash)
}
struct Scratch(PathBuf);
impl Drop for Scratch {
    fn drop(&mut self) {
        if self.0.is_dir() {
            let _ = fs::remove_dir_all(&self.0);
        } else {
            let _ = fs::remove_file(&self.0);
        }
    }
}
async fn cancellable<T>(
    future: impl std::future::Future<Output = Result<T, reqwest::Error>>,
    task: &Task,
) -> Result<T, String> {
    let mut future = Box::pin(future);
    loop {
        task.check()?;
        match tokio::time::timeout(Duration::from_millis(100), future.as_mut()).await {
            Ok(result) => {
                return result.map_err(|e| format!("下载失败，请检查网络或手动导入：{e}"))
            }
            Err(_) => continue,
        }
    }
}
fn download(
    url: &str,
    path: &Path,
    size: u64,
    hash: &str,
    task: &Task,
    report: &impl Fn(Progress),
) -> Result<(), String> {
    task.check()?;
    if verify(path, size, hash, task)? {
        return Ok(());
    }
    fs::create_dir_all(path.parent().ok_or("下载目录无效")?).map_err(|e| e.to_string())?;
    let part = path.with_extension("part");
    let _cleanup = Scratch(part.clone());
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .map_err(|e| e.to_string())?;
    let received = runtime.block_on(async {
        let client = reqwest::Client::builder()
            .connect_timeout(Duration::from_secs(20))
            .read_timeout(Duration::from_secs(30))
            .timeout(Duration::from_secs(1800))
            .user_agent("MOMO-local-ASR/1")
            .build()
            .map_err(|e| e.to_string())?;
        let mut response = cancellable(client.get(url).send(), task)
            .await?
            .error_for_status()
            .map_err(|e| e.to_string())?;
        let mut file = File::create(&part).map_err(|e| e.to_string())?;
        let mut received = 0;
        let mut last = Instant::now();
        loop {
            task.check()?;
            let Some(bytes) = cancellable(response.chunk(), task).await? else {
                break;
            };
            received += bytes.len() as u64;
            if received > size {
                return Err("下载大小超出预期，文件未启用".into());
            }
            file.write_all(&bytes).map_err(|e| e.to_string())?;
            if last.elapsed() > Duration::from_millis(180) {
                report(Progress {
                    stage: format!(
                        "下载 {}",
                        path.file_name().unwrap_or_default().to_string_lossy()
                    ),
                    received,
                    total: size,
                });
                last = Instant::now();
            }
        }
        file.sync_all().map_err(|e| e.to_string())?;
        drop(file);
        Ok::<u64, String>(received)
    })?;
    report(Progress {
        stage: "校验 SHA-256".into(),
        received,
        total: size,
    });
    if !verify(&part, size, hash, task)? {
        return Err("下载文件大小或 SHA-256 校验失败，未启用，请重新下载".into());
    }
    task.check()?;
    fs::rename(&part, path).map_err(|e| e.to_string())
}
fn install(
    root: &Path,
    preset_id: &str,
    task: &Task,
    report: &impl Fn(Progress),
) -> Result<Status, String> {
    let _guard = INSTALL
        .try_lock()
        .map_err(|_| "已有模型正在下载，请等待或停止")?;
    let _recognition_guard = RECOGNIZE
        .try_lock()
        .map_err(|_| "请等待本次语音识别结束后再安装引擎")?;
    if !cfg!(all(windows, target_arch = "x86_64")) {
        return Err("自动安装目前支持 Windows x64".into());
    }
    let preset = presets().into_iter().find(|p| p.id == preset_id);
    if preset.is_none() && preset_id != "engine" {
        return Err("未知语音模型".into());
    }
    let zip_path = root.join("downloads/whisper-v1.8.3.zip");
    download(
        ENGINE_URL,
        &zip_path,
        ENGINE_BYTES,
        ENGINE_HASH,
        task,
        report,
    )?;
    let runtime = root.join("runtime/v1.8.3");
    // 每次从已校验压缩包修复运行时，避免 DLL 缺失仍显示安装完成。
    let mut zip = zip::ZipArchive::new(File::open(&zip_path).map_err(|e| e.to_string())?)
        .map_err(|e| e.to_string())?;
    for i in 0..zip.len() {
        task.check()?;
        let mut entry = zip.by_index(i).map_err(|e| e.to_string())?;
        let relative = entry.enclosed_name().ok_or("引擎包包含无效路径")?;
        if entry.is_dir() {
            continue;
        }
        let dest = runtime.join(relative);
        fs::create_dir_all(dest.parent().ok_or("引擎目录无效")?).map_err(|e| e.to_string())?;
        let mut out = File::create(dest).map_err(|e| e.to_string())?;
        std::io::copy(&mut entry, &mut out).map_err(|e| e.to_string())?;
    }
    let executable = runtime
        .join("Release/whisper-cli.exe")
        .to_string_lossy()
        .into_owned();
    let Some(preset) = preset else {
        task.check()?;
        return bind(root, None, Some(executable));
    };
    let model_path = root.join("models").join(preset.file);
    let url = format!(
        "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/{}",
        preset.file
    );
    download(&url, &model_path, preset.bytes, preset.sha256, task, report)?;
    task.check()?;
    bind(
        root,
        Some(model_path.to_string_lossy().into()),
        Some(executable),
    )
}
#[tauri::command]
pub async fn local_asr_install(
    app: tauri::AppHandle,
    task_id: String,
    preset_id: String,
    on_event: Channel<Progress>,
) -> Result<Status, String> {
    let root = root(&app)?;
    let task = Task::start(task_id)?;
    tauri::async_runtime::spawn_blocking(move || {
        install(&root, &preset_id, &task, &|p| {
            let _ = on_event.send(p);
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

fn validate_wav(wav: &[u8]) -> Result<(), String> {
    if wav.len() < 46 || wav.len() > 44 + 16000 * 180 * 2 || wav.len() % 2 != 0 {
        return Err("录音为空或超过 180 秒".into());
    }
    if &wav[..4] != b"RIFF"
        || &wav[8..16] != b"WAVEfmt "
        || &wav[36..40] != b"data"
        || u32::from_le_bytes(wav[16..20].try_into().unwrap()) != 16
        || u16::from_le_bytes(wav[20..22].try_into().unwrap()) != 1
        || u16::from_le_bytes(wav[22..24].try_into().unwrap()) != 1
        || u32::from_le_bytes(wav[24..28].try_into().unwrap()) != 16000
        || u16::from_le_bytes(wav[34..36].try_into().unwrap()) != 16
        || u32::from_le_bytes(wav[40..44].try_into().unwrap()) as usize != wav.len() - 44
    {
        return Err("本地识别需要 16kHz 单声道 PCM WAV".into());
    }
    Ok(())
}
fn recognize(
    root: &Path,
    model_id: &str,
    wav: &[u8],
    language: &str,
    hint: Option<String>,
    task: &Task,
) -> Result<String, String> {
    let _guard = RECOGNIZE
        .try_lock()
        .map_err(|_| "本地语音识别正在处理上一段，请稍候")?;
    task.check()?;
    validate_wav(wav)?;
    if language.len() > 12
        || !language
            .chars()
            .all(|c| c.is_ascii_alphabetic() || c == '-')
    {
        return Err("无效的识别语言".into());
    }
    let state = status(root)?;
    let model = state
        .models
        .iter()
        .find(|m| m.id == model_id)
        .ok_or("未找到本地 ASR 模型，请在设置中重新选择")?;
    if !model.ready {
        return Err("本地 ASR 引擎或模型文件缺失，请在设置中修复；录音未上传".into());
    }
    let scratch = root.join("temp").join(&task.id);
    fs::create_dir_all(&scratch).map_err(|e| e.to_string())?;
    let _cleanup = Scratch(scratch.clone());
    let input = scratch.join("input.wav");
    let output = scratch.join("result");
    let errors = scratch.join("error.log");
    fs::write(&input, wav).map_err(|e| e.to_string())?;
    let executable = state.executable.ok_or("未配置本地识别引擎")?;
    let mut command = Command::new(&executable);
    command
        .current_dir(Path::new(&executable).parent().ok_or("引擎路径无效")?)
        .args([
            "-m",
            &model.path,
            "-l",
            language,
            "-ng",
            "-np",
            "-otxt",
            "-t",
            "4",
        ])
        .arg("-f")
        .arg(&input)
        .arg("-of")
        .arg(&output)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(File::create(&errors).map_err(|e| e.to_string())?);
    if let Some(hint) = hint {
        command
            .arg("--prompt")
            .arg(hint.chars().take(900).collect::<String>());
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
    task.check()?;
    let child = crate::owned_process_cleanup::spawn_registered(&CHILDREN, &SHUTTING_DOWN, task.id.clone(), || command.spawn())?;
    let start = Instant::now();
    let result = loop {
        if let Err(e) = task.check() {
            break Err(e);
        }
        if start.elapsed() > Duration::from_secs(180) {
            break Err("本地识别超过 180 秒，请改用较小模型或缩短录音".into());
        }
        let exit = child.lock().map_err(|_| "识别进程锁不可用")?.try_wait();
        match exit {
            Ok(Some(exit)) if exit.success() => {
                break fs::read_to_string(output.with_extension("txt"))
                    .map(|s| s.trim().to_string())
                    .map_err(|e| format!("读取识别结果失败：{e}"))
            }
            Ok(Some(exit)) => {
                let mut text = String::new();
                if let Ok(file) = File::open(&errors) {
                    let _ = file.take(4096).read_to_string(&mut text);
                }
                break Err(format!(
                    "本地识别失败（{exit}）：{}",
                    text.chars().take(1200).collect::<String>()
                ));
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(60)),
            Err(e) => break Err(format!("识别进程异常：{e}")),
        }
    };
    let cleanup = crate::owned_process_cleanup::stop_child(&child, crate::owned_process_cleanup::CLEANUP_LIMIT);
    if cleanup.complete() {
        if let Ok(mut children) = CHILDREN.lock() { children.remove(&task.id); }
    } else { crate::runtime_log::record(&format!("本地识别回收未确认 {cleanup:?}")); }
    task.check()?;
    if !cleanup.complete() { return Err("本地识别子进程回收未确认，保留追踪，未采用识别结果".into()); }
    result
}
#[tauri::command]
pub async fn local_asr_transcribe(
    app: tauri::AppHandle,
    task_id: String,
    model_id: String,
    wav: Vec<u8>,
    language: String,
    hint: Option<String>,
) -> Result<String, String> {
    let root = root(&app)?;
    let task = Task::start(task_id)?;
    tauri::async_runtime::spawn_blocking(move || {
        recognize(&root, &model_id, &wav, &language, hint, &task)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    fn temp(name: &str) -> Scratch {
        let p = std::env::temp_dir().join(format!("momo-asr-{name}-{}", std::process::id()));
        fs::create_dir_all(&p).unwrap();
        Scratch(p)
    }
    fn model(path: &Path) {
        let mut f = File::create(path).unwrap();
        f.write_all(&0x67676d6cu32.to_le_bytes()).unwrap();
        f.write_all(&51865u32.to_le_bytes()).unwrap();
        f.set_len(1_000_001).unwrap();
    }
    #[test]
    fn model_validation_and_registration() {
        let dir = temp("registry");
        let p = dir.0.join("ggml-base.bin");
        fs::write(&p, b"not a model").unwrap();
        assert!(!valid_model(&p));
        assert!(bind(&dir.0, Some(p.to_string_lossy().into()), None).is_err());
        model(&p);
        let s = bind(&dir.0, Some(p.to_string_lossy().into()), None).unwrap();
        assert_eq!(s.models.len(), 1);
        assert!(!s.models[0].ready);
        let s = bind(&dir.0, Some(p.to_string_lossy().into()), None).unwrap();
        assert_eq!(s.models.len(), 1);
        fs::remove_file(p).unwrap();
        assert!(!status(&dir.0).unwrap().models[0].ready);
    }
    #[test]
    fn bounded_scan_ignores_partial_and_wrong_models() {
        let dir = temp("scan");
        model(&dir.0.join("ggml-tiny.bin"));
        model(&dir.0.join("ggml-base.part"));
        fs::write(dir.0.join("ggml-wrong.bin"), b"bad").unwrap();
        fs::create_dir(dir.0.join("node_modules")).unwrap();
        model(&dir.0.join("node_modules/ggml-hidden.bin"));
        let scan = scan_roots(vec![dir.0.clone(), dir.0.clone()]);
        assert_eq!(scan.candidates.len(), 1);
        assert!(!scan.truncated);
    }
    #[test]
    fn cancel_and_hash_validation() {
        let dir = temp("hash");
        let p = dir.0.join("x");
        fs::write(&p, b"abc").unwrap();
        let task = Task::start("qa-hash".into()).unwrap();
        assert!(verify(
            &p,
            3,
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
            &task
        )
        .unwrap());
        assert!(!verify(&p, 4, "wrong", &task).unwrap());
        local_asr_cancel(task.id.clone());
        assert!(verify(&p, 3, "wrong", &task).is_err());
        assert!(validate_wav(b"broken wav").is_err());
        assert!(Task::start("../outside".into()).is_err());
    }
    #[test]
    fn stalled_download_is_cancellable() {
        let task = Task::start("qa-stalled".into()).unwrap();
        let id = task.id.clone();
        let worker = std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(80));
            local_asr_cancel(id);
        });
        let runtime = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap();
        let start = Instant::now();
        let result = runtime.block_on(cancellable(
            std::future::pending::<Result<(), reqwest::Error>>(),
            &task,
        ));
        worker.join().unwrap();
        assert!(result.unwrap_err().contains("取消"));
        assert!(start.elapsed() < Duration::from_secs(1));
    }
    #[test]
    fn corrupt_download_never_replaces_existing_model() {
        use std::net::TcpListener;
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let server = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut buf = [0; 4096];
            let _ = stream.read(&mut buf);
            stream
                .write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 3\r\nConnection: close\r\n\r\nbad")
                .unwrap();
        });
        let dir = temp("corrupt");
        let path = dir.0.join("model.bin");
        fs::write(&path, b"keep existing model").unwrap();
        let task = Task::start("qa-corrupt".into()).unwrap();
        let result = download(
            &format!("http://{addr}"),
            &path,
            3,
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
            &task,
            &|_| {},
        );
        server.join().unwrap();
        assert!(result.unwrap_err().contains("校验失败"));
        assert_eq!(fs::read(&path).unwrap(), b"keep existing model");
        assert!(!path.with_extension("part").exists());
    }
    // 只启动本测试的隐藏短命辅助进程，不调用模型或真实ASR安装。
    #[cfg(windows)]
    fn probe_fixture(script: &str) -> std::io::Result<std::process::Child> {
        use std::os::windows::process::CommandExt;
        Command::new("powershell.exe").args(["-NoProfile", "-NonInteractive", "-Command", script])
            .creation_flags(0x08000000).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).spawn()
    }
    #[cfg(windows)]
    fn finish_probe_fixture(child: &Arc<Mutex<std::process::Child>>) {
        let mut process = child.lock().unwrap(); let _ = process.kill(); let _ = process.wait();
    }
    #[test]
    fn probe_closed_gate_does_not_spawn() {
        let children = Mutex::new(HashMap::new()); let closing = AtomicBool::new(true); let called = AtomicBool::new(false);
        let ready = probe_process(&children, &closing, Duration::from_millis(20), || {
            called.store(true, Ordering::SeqCst); Err(std::io::Error::other("不应启动"))
        });
        assert!(!ready && !called.load(Ordering::SeqCst)); assert!(children.lock().unwrap().is_empty());
    }
    #[cfg(windows)]
    #[test]
    fn probe_requires_actual_success_and_reaps_only_self() {
        let children = Mutex::new(HashMap::new()); let closing = AtomicBool::new(false);
        let success = probe_process(&children, &closing, Duration::from_secs(3), || probe_fixture("exit 0"));
        let failure = probe_process(&children, &closing, Duration::from_secs(3), || probe_fixture("exit 7"));
        let absent = probe_process(&children, &closing, Duration::from_secs(3), || Err(std::io::Error::other("缺失")));
        let empty = children.lock().unwrap().is_empty();
        // 任何失败断言之前仍回收本fixture的登记进程。
        for child in children.lock().unwrap().values() { finish_probe_fixture(child); }
        assert!(success); assert!(!failure && !absent); assert!(empty);
    }
    #[cfg(windows)]
    #[test]
    fn probe_timeout_keeps_unconfirmed_child_tracked() {
        let children = Arc::new(Mutex::new(HashMap::new())); let closing = Arc::new(AtomicBool::new(false));
        let registry = children.clone(); let state = closing.clone();
        let (finished, response) = std::sync::mpsc::channel();
        let worker = std::thread::spawn(move || {
            let ready = probe_process(&registry, &state, Duration::from_millis(50), || probe_fixture("Start-Sleep -Seconds 30"));
            let _ = finished.send(ready);
        });
        let deadline = Instant::now() + Duration::from_secs(3);
        let child = loop {
            if let Some(child) = children.lock().unwrap().values().next().cloned() { break Some(child); }
            if Instant::now() >= deadline { break None; } std::thread::sleep(Duration::from_millis(1));
        };
        let held = child.as_ref().map(|child| child.lock().unwrap());
        let result = response.recv_timeout(Duration::from_secs(2));
        let tracked = child.as_ref().is_some_and(|child| children.lock().unwrap().values().any(|entry| Arc::ptr_eq(entry, child)));
        // 先释放阻塞条件并回收，测试失败也不能把worker永远留在join。
        drop(held); closing.store(true, Ordering::Release);
        for child in children.lock().unwrap().values() { finish_probe_fixture(child); }
        if let Some(child) = child { finish_probe_fixture(&child); }
        worker.join().unwrap();
        assert!(matches!(result, Ok(false)) && tracked);
    }
    #[cfg(windows)]
    #[test]
    fn concurrent_probes_close_without_crossing_recognition_scope() {
        let recognition = Arc::new(Mutex::new(probe_fixture("Start-Sleep -Seconds 30").unwrap()));
        let outside = Arc::new(Mutex::new(probe_fixture("Start-Sleep -Seconds 30").unwrap()));
        let children = Arc::new(Mutex::new(HashMap::from([("recognition".into(), recognition.clone())])));
        let closing = Arc::new(AtomicBool::new(false)); let mut workers = Vec::new();
        for _ in 0..2 {
            let registry = children.clone(); let state = closing.clone();
            workers.push(std::thread::spawn(move || probe_process(&registry, &state, Duration::from_secs(5), || probe_fixture("Start-Sleep -Seconds 30"))));
        }
        let deadline = Instant::now() + Duration::from_secs(3);
        let registered = loop {
            let entries = children.lock().unwrap();
            if entries.len() == 3 { break entries.keys().filter(|id| id.starts_with("asr-probe::")).count() == 2; }
            drop(entries); if Instant::now() >= deadline { break false; } std::thread::sleep(Duration::from_millis(2));
        };
        closing.store(true, Ordering::Release);
        let results: Vec<_> = workers.into_iter().map(|worker| worker.join().unwrap()).collect();
        let own_alive = recognition.lock().unwrap().try_wait().unwrap().is_none();
        let outside_alive = outside.lock().unwrap().try_wait().unwrap().is_none();
        let preserved = { let entries = children.lock().unwrap(); entries.len() == 1 && Arc::ptr_eq(entries.get("recognition").unwrap(), &recognition) };
        for child in children.lock().unwrap().values() { finish_probe_fixture(child); }
        finish_probe_fixture(&outside);
        assert!(registered && results.iter().all(|ready| !ready)); assert!(own_alive && outside_alive && preserved);
    }
    #[test]
    #[ignore = "真实下载默认模型并在本机离线识别，显式运行"]
    fn real_install_and_recognize() {
        let root = PathBuf::from(std::env::var_os("APPDATA").unwrap())
            .join("site.jinpengi.momo/local-asr");
        let task = Task::start("qa-real-install".into()).unwrap();
        let s = install(&root, "whisper-base", &task, &|p| {
            eprintln!("{} {}/{}", p.stage, p.received, p.total)
        })
        .unwrap();
        assert!(s.models.iter().any(|m| m.id == "whisper-base" && m.ready));
        let wav =
            fs::read(std::env::var("MOMO_ASR_TEST_WAV").expect("请提供测试 WAV 路径")).unwrap();
        let text = recognize(&root, "whisper-base", &wav, "en", None, &task).unwrap();
        eprintln!("离线识别：{text}");
        assert!(text.to_lowercase().contains("country"));
        assert!(!root.join("temp/qa-real-install").exists());
    }
}
