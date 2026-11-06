//! 可选 CPU 部件识别。安装只由显式命令触发，版本与下载字节均来自随包锁。
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    fs::{self, File},
    io::{Read, Write},
    path::{Component, Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, LazyLock, Mutex,
    },
    time::{Duration, Instant},
};
use tauri::{Emitter, Manager};

const LOCK: &str = include_str!("../../tools/vector-parts/runtime-lock.json");
const REQUIREMENTS: &str = include_str!("../../tools/vector-parts/requirements-lock.txt");
const WORKER: &str = include_str!("../../tools/vector-parts/worker.py");
const DETECT_TIMEOUT: Duration = Duration::from_secs(300);
static OPERATIONS: Mutex<()> = Mutex::new(());
static STATUS_CHECK: Mutex<()> = Mutex::new(());
static TASKS: LazyLock<Mutex<TaskTable>> = LazyLock::new(|| Mutex::new(TaskTable::default()));
static CLOSING: AtomicBool = AtomicBool::new(false);

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RuntimeLock {
    schema_version: u32,
    uv: UvLock,
    python: PythonLock,
    packages: PackageLock,
    models: Vec<ModelLock>,
    detection: DetectionLock,
}
#[derive(Deserialize)]
struct UvLock {
    version: String,
    url: String,
    sha256: String,
    size: u64,
    binary: String,
}
#[derive(Deserialize)]
struct PythonLock {
    version: String,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PackageLock {
    lock_file: String,
    require_hashes: bool,
    no_deps: bool,
    indexes: HashMap<String, IndexLock>,
    index_strategy: String,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct IndexLock {
    index_url: String,
    extra_index_url: Option<String>,
    find_links: Option<String>,
}
#[derive(Deserialize)]
struct ModelLock {
    repo: String,
    revision: String,
    files: Vec<LockedFile>,
    urls: HashMap<String, Value>,
}
#[derive(Clone, Serialize, Deserialize)]
struct LockedFile {
    file: String,
    size: u64,
    sha256: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    mtime: Option<String>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct DetectionLock {
    device: String,
    box_threshold: f64,
    text_threshold: f64,
    prompt_groups: Vec<String>,
}

fn lock() -> Result<RuntimeLock, String> {
    let data: RuntimeLock =
        serde_json::from_str(LOCK).map_err(|e| format!("部件识别版本锁无效：{e}"))?;
    if data.schema_version != 1
        || data.models.len() != 2
        || data.detection.device != "cpu"
        || data.detection.prompt_groups.len() != 3
        || !(0.0..=1.0).contains(&data.detection.box_threshold)
        || !(0.0..=1.0).contains(&data.detection.text_threshold)
        || !data.packages.require_hashes
        || !data.packages.no_deps
    {
        return Err("部件识别版本锁不符合离线 CPU 安装合同".into());
    }
    Ok(data)
}
fn digest(data: &[u8]) -> String {
    format!("{:x}", Sha256::digest(data))
}
fn fingerprint() -> String {
    digest(format!("{LOCK}\n{REQUIREMENTS}\n{WORKER}").as_bytes())
}
fn model_version(data: &RuntimeLock) -> String {
    data.models
        .iter()
        .map(|m| format!("{}@{}", m.repo, m.revision))
        .collect::<Vec<_>>()
        .join("+")
}
fn root(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map(|p| p.join("vector-parts"))
        .map_err(|e| format!("无法读取部件识别安装目录：{e}"))
}

/// 路径只能是根目录内的普通文件；拒绝符号链接、junction、盘符与上跳。
fn bounded(root: &Path, relative: &str) -> Result<PathBuf, String> {
    if relative.is_empty()
        || relative.contains(['\\', ':', '\0'])
        || relative
            .split('/')
            .any(|s| s.is_empty() || s == "." || s == "..")
    {
        return Err("部件识别路径越出安装目录".into());
    }
    let path = Path::new(relative);
    if path
        .components()
        .any(|p| !matches!(p, Component::Normal(_)))
    {
        return Err("部件识别路径越界".into());
    }
    let mut current = root.to_path_buf();
    reject_link(&current)?;
    for component in path.components() {
        current.push(component);
        reject_link(&current)?;
    }
    Ok(current)
}
fn reject_link(path: &Path) -> Result<(), String> {
    if let Ok(meta) = fs::symlink_metadata(path) {
        reject_metadata_link(&meta)?;
    }
    Ok(())
}
fn reject_metadata_link(meta: &fs::Metadata) -> Result<(), String> {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if meta.file_attributes() & 0x400 != 0 {
            return Err("部件识别目录不允许重解析点".into());
        }
    }
    if meta.file_type().is_symlink() {
        return Err("部件识别目录不允许符号链接".into());
    }
    Ok(())
}
fn locked_python(root: &Path, data: &RuntimeLock) -> Result<PathBuf, String> {
    let parts: Vec<_> = data.python.version.split('.').collect();
    if parts.len() != 3
        || parts
            .iter()
            .any(|p| p.is_empty() || !p.bytes().all(|c| c.is_ascii_digit()))
    {
        return Err("锁定 Python 版本无效".into());
    }
    bounded(
        root,
        &format!(
            "python/cpython-{}-windows-x86_64-none/python.exe",
            data.python.version
        ),
    )
}

// 仅清单遍历允许跳过 uv 创建的目录联结；常规 bounded 路径仍严格拒绝。
#[cfg(windows)]
fn is_uv_python_junction(root: &Path, relative: &str) -> Result<bool, String> {
    use std::os::windows::{ffi::OsStrExt, fs::MetadataExt};
    use windows::{
        core::PCWSTR,
        Win32::Storage::FileSystem::{FindClose, FindFirstFileW, WIN32_FIND_DATAW},
    };
    if !relative.starts_with("python/cpython-") || relative[7..].contains('/') {
        return Ok(false);
    }
    let data = lock()?;
    let parts: Vec<_> = data.python.version.split('.').collect();
    let full_exe = locked_python(root, &data)?;
    if relative
        != format!(
            "python/cpython-{}.{}-windows-x86_64-none",
            parts[0], parts[1]
        )
    {
        return Ok(false);
    }
    let parent = bounded(root, "python")?;
    let path = parent.join(relative.rsplit('/').next().unwrap());
    let meta = match fs::symlink_metadata(&path) {
        Ok(meta) => meta,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(false),
        Err(e) => return Err(e.to_string()),
    };
    if meta.file_attributes() & 0x410 != 0x410 {
        return Ok(false);
    }
    let wide: Vec<u16> = path
        .as_os_str()
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();
    let mut info = WIN32_FIND_DATAW::default();
    let handle =
        unsafe { FindFirstFileW(PCWSTR(wide.as_ptr()), &mut info) }.map_err(|e| e.to_string())?;
    unsafe { FindClose(handle) }.map_err(|e| e.to_string())?;
    // IO_REPARSE_TAG_MOUNT_POINT，排除目录符号链接和其他重解析点。
    if info.dwReserved0 != 0xA0000003 {
        return Ok(false);
    }
    let target = full_exe.parent().ok_or("锁定 Python 路径无效")?;
    reject_link(target)?;
    Ok(fs::canonicalize(&path)
        .ok()
        .zip(fs::canonicalize(target).ok())
        .is_some_and(|(a, b)| a == b))
}
#[cfg(not(windows))]
fn is_uv_python_junction(_root: &Path, _relative: &str) -> Result<bool, String> {
    Ok(false)
}

fn venv_home_matches(root: &Path, data: &RuntimeLock) -> Result<bool, String> {
    let expected = locked_python(root, data)?
        .parent()
        .ok_or("锁定 Python 路径无效")?
        .to_path_buf();
    let config = match fs::read_to_string(bounded(root, "runtime/pyvenv.cfg")?) {
        Ok(v) => v,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(false),
        Err(e) => return Err(format!("读取虚拟环境配置失败：{e}")),
    };
    let normalize = |s: &str| s.trim().replace('/', "\\").to_ascii_lowercase();
    let parts: Vec<_> = data.python.version.split('.').collect();
    let alias = format!(
        "python/cpython-{}.{}-windows-x86_64-none",
        parts[0], parts[1]
    );
    let alias_path = root.join(&alias);
    for (key, value) in config.lines().filter_map(|line| line.split_once('=')) {
        if key.trim() != "home" {
            continue;
        }
        let home = normalize(value);
        if home == normalize(&expected.to_string_lossy()) {
            return Ok(true);
        }
        if home == normalize(&alias_path.to_string_lossy()) {
            return is_uv_python_junction(root, &alias);
        }
    }
    Ok(false)
}
fn valid_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 80
        && id
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_')
}
#[derive(Default)]
struct TaskTable {
    active: HashMap<String, (Arc<AtomicBool>, bool)>,
    canceled: HashMap<String, Instant>,
}
impl TaskTable {
    fn start(&mut self, id: &str, install: bool) -> Result<Arc<AtomicBool>, String> {
        if !valid_id(id) {
            return Err("部件识别任务编号无效".into());
        }
        if self.active.contains_key(id) {
            return Err("同编号部件任务仍在执行".into());
        }
        self.canceled
            .retain(|_, time| time.elapsed() < Duration::from_secs(60));
        let flag = Arc::new(AtomicBool::new(self.canceled.remove(id).is_some()));
        self.active.insert(id.into(), (flag.clone(), install));
        Ok(flag)
    }
    fn cancel(&mut self, id: &str) {
        if let Some((flag, _)) = self.active.get(id) {
            flag.store(true, Ordering::Release);
        } else if valid_id(id) && self.canceled.len() < 64 {
            self.canceled.insert(id.into(), Instant::now());
        }
    }
}
struct Task {
    id: String,
    canceled: Arc<AtomicBool>,
}
impl Task {
    fn start(id: String, install: bool) -> Result<Self, String> {
        if CLOSING.load(Ordering::Acquire) {
            return Err("应用正在退出".into());
        }
        let canceled = TASKS
            .lock()
            .map_err(|_| "部件任务锁不可用")?
            .start(&id, install)?;
        Ok(Self { id, canceled })
    }
    fn check(&self) -> Result<(), String> {
        if CLOSING.load(Ordering::Acquire) || self.canceled.load(Ordering::Acquire) {
            Err("已取消部件识别任务".into())
        } else {
            Ok(())
        }
    }
}
impl Drop for Task {
    fn drop(&mut self) {
        if let Ok(mut tasks) = TASKS.lock() {
            tasks.active.remove(&self.id);
        }
    }
}
#[tauri::command]
pub fn vector_parts_cancel(task_id: String) {
    if let Ok(mut tasks) = TASKS.lock() {
        tasks.cancel(&task_id);
    }
}
pub fn stop_all() {
    CLOSING.store(true, Ordering::Release);
    if let Ok(tasks) = TASKS.lock() {
        for (flag, _) in tasks.active.values() {
            flag.store(true, Ordering::Release);
        }
    }
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Progress {
    task_id: String,
    step: u8,
    stage: String,
    received: u64,
    total: u64,
    completed: u32,
    steps: u32,
}
fn report(task: &Task, step: u8, stage: &str, received: u64, total: u64, sink: &impl Fn(Progress)) {
    sink(Progress {
        task_id: task.id.clone(),
        step,
        stage: stage.into(),
        received,
        total,
        completed: step.saturating_sub(1) as u32,
        steps: 7,
    });
}
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Registry {
    schema_version: u32,
    fingerprint: String,
    model_version: String,
    job_memory_limit: u64,
    measured_peak_commit: u64,
    files: Vec<LockedFile>,
}
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    state: String,
    model_version: String,
    message: Option<String>,
    job_memory_limit: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    partial_bytes: Option<u64>,
}
fn make_status(
    state: &str,
    message: Option<String>,
    memory: Option<u64>,
    partial_bytes: Option<u64>,
) -> Result<Status, String> {
    Ok(Status {
        state: state.into(),
        model_version: model_version(&lock()?),
        message,
        job_memory_limit: memory,
        partial_bytes,
    })
}
fn check_status(root: &Path, installing: bool) -> Result<Status, String> {
    check_status_for_task(root, installing, None)
}
fn check_status_for_task(
    root: &Path,
    installing: bool,
    task: Option<&Task>,
) -> Result<Status, String> {
    check_status_with_lock(root, installing, task, &lock()?)
}
fn check_status_with_lock(
    root: &Path,
    installing: bool,
    task: Option<&Task>,
    data: &RuntimeLock,
) -> Result<Status, String> {
    check_status_mode(root, installing, task, data, false, &|_| {})
}
fn check_status_mode(
    root: &Path,
    installing: bool,
    task: Option<&Task>,
    data: &RuntimeLock,
    full: bool,
    sink: &impl Fn(Progress),
) -> Result<Status, String> {
    if installing {
        return make_status("installing", None, None, None);
    }
    let _check = STATUS_CHECK.lock().map_err(|_| "部件状态检查锁不可用")?;
    if let Some(task) = task {
        task.check()?;
    }
    if !root.exists() {
        return make_status("notInstalled", None, None, None);
    }
    reject_link(root)?;
    let path = bounded(root, "registry.json")?;
    if !path.exists() {
        return make_status(
            "notInstalled",
            Some("尚未完成安装，可继续安装".into()),
            None,
            Some(partial_model_bytes(root, data, task)?),
        );
    }
    let mut raw: Value = match fs::read(&path)
        .ok()
        .and_then(|v| serde_json::from_slice(&v).ok())
    {
        Some(v) => v,
        None => return make_status("damaged", Some("安装注册表损坏，请修复".into()), None, None),
    };
    let registry: Registry = match serde_json::from_value(raw.clone()) {
        Ok(v) => v,
        Err(_) => return make_status("damaged", Some("安装注册表损坏，请修复".into()), None, None),
    };
    if registry.schema_version != 1 || registry.fingerprint != fingerprint() {
        return make_status("needsUpdate", Some("部件识别版本锁已更新".into()), None, None);
    }
    if !venv_home_matches(root, data)? {
        return make_status(
            "damaged",
            Some("虚拟环境 Python 路径不符，请修复".into()),
            None,
            None,
        );
    }
    if registry.measured_peak_commit == 0
        || registry.measured_peak_commit.checked_mul(2) != Some(registry.job_memory_limit)
        || registry.files.is_empty()
    {
        return make_status("damaged", Some("安装内存测量或文件清单无效".into()), None, None);
    }
    if registry.model_version != model_version(data) {
        return make_status("damaged", Some("模型版本记录不符".into()), None, None);
    }
    // 模型哈希必须直接匹配发行锁，不能只相信本地注册表。
    let required = std::iter::once("uv/uv.exe".to_string())
        .chain(std::iter::once("runtime/Scripts/python.exe".into()))
        .chain([
            "worker.py".into(),
            "runtime-lock.json".into(),
            "requirements-lock.txt".into(),
        ])
        .chain(data.models.iter().flat_map(|m| {
            m.files
                .iter()
                .map(move |f| format!("models/{}/{}", m.repo.replace('/', "_"), f.file))
        }));
    if required
        .into_iter()
        .any(|name| !registry.files.iter().any(|f| f.file == name))
    {
        return make_status("damaged", Some("安装清单不完整".into()), None, None);
    }
    for model in &data.models {
        for file in &model.files {
            let name = format!("models/{}/{}", model.repo.replace('/', "_"), file.file);
            if !registry
                .files
                .iter()
                .any(|f| f.file == name && f.sha256 == file.sha256 && f.size == file.size)
            {
                return make_status("damaged", Some("模型与锁定版本不符".into()), None, None);
            }
        }
    }
    for (name, bytes) in [
        ("worker.py", WORKER.as_bytes()),
        ("runtime-lock.json", LOCK.as_bytes()),
        ("requirements-lock.txt", REQUIREMENTS.as_bytes()),
    ] {
        if !registry
            .files
            .iter()
            .any(|f| f.file == name && f.sha256 == digest(bytes))
        {
            return make_status("damaged", Some("运行脚本与发行版本不符".into()), None, None);
        }
    }
    let Some(mtimes) = check_files(root, &registry.files, full, task, sink)? else {
        return make_status(
            "damaged",
            Some("文件缺失或校验失败，请运行完整校验或修复".into()),
            None,
            None,
        );
    };
    let mut changed = false;
    for ((file, mtime), value) in registry
        .files
        .iter()
        .zip(mtimes)
        .zip(raw["files"].as_array_mut().ok_or("安装文件清单无效")?)
    {
        if file.mtime.as_ref() != Some(&mtime) {
            value["mtime"] = Value::String(mtime);
            changed = true;
        }
    }
    if let Some(task) = task {
        task.check()?;
    }
    if changed {
        // 只更新 mtime；保留未知扩展、原哈希/大小、指纹与内存实测记录。
        atomic_write(
            &path,
            &serde_json::to_vec_pretty(&raw).map_err(|e| e.to_string())?,
        )?;
    }
    make_status("installed", None, Some(registry.job_memory_limit), None)
}

// 未完成安装的进度仅供显示：统计半成品及大小匹配的锁定文件，不读取内容。
// 真正的大小与 SHA-256 校验仍在安装时执行，不凭此进度判定已安装。
fn partial_model_bytes(root: &Path, data: &RuntimeLock, task: Option<&Task>) -> Result<u64, String> {
    fn walk(path: &Path, task: Option<&Task>) -> Result<u64, String> {
        if !path.exists() { return Ok(0); }
        reject_link(path)?;
        let mut total = 0u64;
        for entry in fs::read_dir(path).map_err(|e| e.to_string())? {
            if let Some(task) = task { task.check()?; }
            let entry = entry.map_err(|e| e.to_string())?;
            let meta = fs::symlink_metadata(entry.path()).map_err(|e| e.to_string())?;
            reject_metadata_link(&meta)?;
            if meta.is_dir() { total = total.saturating_add(walk(&entry.path(), task)?); }
            else if meta.is_file() && entry.path().extension().is_some_and(|e| e == "download") {
                total = total.saturating_add(meta.len());
            }
        }
        Ok(total)
    }
    let mut total = walk(&bounded(root, "models")?, task)?;
    for model in &data.models {
        for file in &model.files {
            if let Some(task) = task { task.check()?; }
            let path = bounded(root, &format!("models/{}/{}", model.repo.replace('/', "_"), file.file))?;
            match fs::metadata(&path) {
                Ok(meta) if meta.is_file() && meta.len() == file.size => total = total.saturating_add(file.size),
                Ok(_) => {},
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => {},
                Err(e) => return Err(e.to_string()),
            }
        }
    }
    Ok(total)
}

fn file_mtime(meta: &fs::Metadata) -> Result<String, String> {
    Ok(meta
        .modified()
        .map_err(|e| e.to_string())?
        .duration_since(std::time::UNIX_EPOCH)
        .map_err(|e| e.to_string())?
        .as_nanos()
        .to_string())
}

/// Windows 的 DirEntry 自带不跟随链接的元数据，一次目录枚举即可检查整组文件。
/// 缓存只存活于本次检查，仍拒绝每个登记文件及其祖先的重解析点。
fn status_metadata(
    root: &Path,
    relative: &str,
    dirs: &mut HashMap<PathBuf, HashMap<std::ffi::OsString, fs::Metadata>>,
) -> Result<Option<(PathBuf, fs::Metadata)>, String> {
    if relative.is_empty()
        || relative.contains(['\\', ':', '\0'])
        || relative
            .split('/')
            .any(|s| s.is_empty() || s == "." || s == "..")
    {
        return Err("部件识别路径越出安装目录".into());
    }
    // 同目录的后续文件直接取本轮枚举快照，避免重复构造/查找所有祖先路径。
    let (parent, name) = relative.rsplit_once('/').unwrap_or(("", relative));
    let parent_path = root.join(parent);
    if let Some(entries) = dirs.get(&parent_path) {
        return match entries.get(std::ffi::OsStr::new(name)) {
            Some(meta) => {
                reject_metadata_link(meta)?;
                Ok(Some((parent_path.join(name), meta.clone())))
            }
            None => Ok(None),
        };
    }
    let mut path = root.to_path_buf();
    let parts: Vec<_> = relative.split('/').collect();
    for (index, part) in parts.iter().enumerate() {
        if !dirs.contains_key(&path) {
            let mut entries = HashMap::new();
            for entry in fs::read_dir(&path).map_err(|e| e.to_string())? {
                let entry = entry.map_err(|e| e.to_string())?;
                entries.insert(
                    entry.file_name(),
                    entry.metadata().map_err(|e| e.to_string())?,
                );
            }
            dirs.insert(path.clone(), entries);
        }
        let Some(meta) = dirs
            .get(&path)
            .and_then(|entries| entries.get(std::ffi::OsStr::new(part)))
        else {
            return Ok(None);
        };
        reject_metadata_link(meta)?;
        path.push(part);
        if index + 1 == parts.len() {
            return Ok(Some((path, meta.clone())));
        }
        if !meta.is_dir() {
            return Ok(None);
        }
    }
    Ok(None)
}

fn check_files(
    root: &Path,
    files: &[LockedFile],
    full: bool,
    task: Option<&Task>,
    sink: &impl Fn(Progress),
) -> Result<Option<Vec<String>>, String> {
    reject_link(root)?;
    let mut dirs = HashMap::new();
    let mut mtimes = Vec::with_capacity(files.len());
    // 旧登记缺少任一 mtime，必须先完整核验全部文件后才可迁移。
    let full = full || files.iter().any(|f| f.mtime.is_none());
    for (i, file) in files.iter().enumerate() {
        if let Some(task) = task {
            task.check()?;
        }
        let Some((path, meta)) = status_metadata(root, &file.file, &mut dirs)? else {
            return Ok(None);
        };
        if !meta.is_file() {
            return Ok(None);
        }
        let mtime = file_mtime(&meta)?;
        if full || meta.len() != file.size || file.mtime.as_ref() != Some(&mtime) {
            if !verify(&path, file.size, &file.sha256, task)? {
                return Ok(None);
            }
            let after = fs::symlink_metadata(&path).map_err(|e| e.to_string())?;
            reject_metadata_link(&after)?;
            if after.len() != meta.len() || file_mtime(&after)? != mtime {
                return Err("文件在校验期间改变，请重试".into());
            }
        }
        mtimes.push(mtime);
        if let Some(task) = task {
            if i % 64 == 0 || i + 1 == files.len() {
                sink(Progress {
                    task_id: task.id.clone(),
                    step: 1,
                    stage: format!(
                        "{} · {}/{}",
                        if full { "完整校验" } else { "快速检查" },
                        i + 1,
                        files.len()
                    ),
                    received: (i + 1) as u64,
                    total: files.len() as u64,
                    completed: 0,
                    steps: 1,
                });
            }
        }
    }
    Ok(Some(mtimes))
}
fn verify(path: &Path, size: u64, hash: &str, task: Option<&Task>) -> Result<bool, String> {
    let mut file = match File::open(path) {
        Ok(f) => f,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(false),
        Err(e) => return Err(format!("读取部件文件失败：{e}")),
    };
    if file.metadata().map_err(|e| e.to_string())?.len() != size {
        return Ok(false);
    }
    let mut hasher = Sha256::new();
    let mut buffer = [0u8; 128 * 1024];
    loop {
        if let Some(task) = task {
            task.check()?;
        }
        let n = file.read(&mut buffer).map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        hasher.update(&buffer[..n]);
    }
    Ok(format!("{:x}", hasher.finalize()) == hash)
}
fn atomic_write(path: &Path, bytes: &[u8]) -> Result<(), String> {
    fs::create_dir_all(path.parent().ok_or("安装路径无父目录")?).map_err(|e| e.to_string())?;
    let part = path.with_extension("tmp");
    let mut file = File::create(&part).map_err(|e| e.to_string())?;
    file.write_all(bytes)
        .and_then(|_| file.sync_all())
        .map_err(|e| e.to_string())?;
    drop(file);
    fs::rename(part, path).map_err(|e| e.to_string())
}
// 网络失败才自动重试；取消、磁盘错误和校验错误立即返回。
enum DownloadFailure {
    Network(String),
    Other(String),
}
impl From<String> for DownloadFailure {
    fn from(error: String) -> Self { Self::Other(error) }
}
async fn cancellable<T>(
    future: impl std::future::Future<Output = Result<T, reqwest::Error>>,
    task: &Task,
) -> Result<T, DownloadFailure> {
    let mut future = Box::pin(future);
    loop {
        task.check()?;
        if let Ok(result) = tokio::time::timeout(Duration::from_millis(100), future.as_mut()).await {
            return result.map_err(|e| DownloadFailure::Network(e.to_string()));
        }
    }
}
fn download_integrity_error(partial: &Path, reason: &str) -> String {
    match fs::remove_file(partial) {
        Ok(()) => format!("{reason}；校验失败，已清除半成品，请重试"),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => format!("{reason}；校验失败，已清除半成品，请重试"),
        Err(e) => format!("{reason}；校验失败，清除半成品失败：{e}"),
    }
}
fn content_range(response: &reqwest::Response, start: u64, size: u64) -> bool {
    let parse = || {
        let value = response.headers().get(reqwest::header::CONTENT_RANGE)?.to_str().ok()?;
        let (range, total) = value.strip_prefix("bytes ")?.split_once('/')?;
        let (first, last) = range.split_once('-')?;
        Some((first.parse::<u64>().ok()?, last.parse::<u64>().ok()?, total.parse::<u64>().ok()?))
    };
    parse().is_some_and(|(first, last, total)| first == start && total == size && last >= first && last < size
        && response.content_length().is_none_or(|n| n == last - first + 1))
}
fn download(
    url: &str,
    path: &Path,
    size: u64,
    hash: &str,
    task: &Task,
    direct: bool,
    step: u8,
    sink: &impl Fn(Progress),
) -> Result<(), String> {
    download_inner(url, path, size, hash, task, direct, step, sink).map_err(|error| {
        if error == "已取消部件识别任务" { error }
        else if error.contains("校验失败") { format!("部件模型下载失败：{error}") } else {
            format!("部件模型下载失败：{error}。已下载的部分已保留，可稍后继续，或切换下载源后继续")
        }
    })
}
fn download_inner(
    url: &str,
    path: &Path,
    size: u64,
    hash: &str,
    task: &Task,
    direct: bool,
    step: u8,
    sink: &impl Fn(Progress),
) -> Result<(), String> {
    task.check()?;
    if verify(path, size, hash, Some(task))? {
        report(task, step, "已校验，跳过已下载文件", size, size, sink);
        return Ok(());
    }
    let parsed = reqwest::Url::parse(url).map_err(|_| "锁定下载地址无效")?;
    // 仅测试允许回环 HTTP；生产请求及 CDN 重定向始终强制 HTTPS。
    let test_http = cfg!(test) && parsed.scheme() == "http"
        && matches!(parsed.host_str(), Some("127.0.0.1" | "localhost" | "[::1]"));
    if (parsed.scheme() != "https" && !test_http) || !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("锁定下载地址必须为 HTTPS".into());
    }
    fs::create_dir_all(path.parent().ok_or("下载路径无效")?).map_err(|e| e.to_string())?;
    let partial = path.with_extension("download");
    reject_link(&partial)?;
    let partial_len = || -> Result<u64, String> {
        match fs::metadata(&partial) {
            Ok(meta) => Ok(meta.len()),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(0),
            Err(e) => Err(e.to_string()),
        }
    };
    if partial_len()? > size {
        fs::remove_file(&partial).map_err(|e| e.to_string())?;
    }
    // 完整半成品直接验哈希，不建连接，也不浪费一次下载。
    if partial_len()? != size || !partial.exists() {
        let runtime = tokio::runtime::Builder::new_current_thread().enable_all().build().map_err(|e| e.to_string())?;
        runtime.block_on(async {
            let mut builder = reqwest::Client::builder()
                .connect_timeout(Duration::from_secs(20))
                .read_timeout(Duration::from_secs(30))
                .https_only(!test_http)
                .user_agent("MOMO-vector-parts/1");
            if direct { builder = builder.no_proxy(); }
            let client = builder.build().map_err(|e| e.to_string())?;
            let mut retries = 0usize;
            loop {
                task.check()?;
                if partial_len()? == size && partial.exists() { break; }
                let attempt = async {
                    let mut restarted = false;
                    loop {
                        task.check()?;
                        let mut received = partial_len()?;
                        let mut request = client.get(parsed.clone());
                        if received > 0 {
                            request = request.header(reqwest::header::RANGE, format!("bytes={received}-"));
                        }
                        let mut response = cancellable(request.send(), task).await?;
                        let status = response.status();
                        if status == reqwest::StatusCode::RANGE_NOT_SATISFIABLE
                            || (status == reqwest::StatusCode::PARTIAL_CONTENT && !content_range(&response, received, size)) {
                            if restarted {
                                return Err(DownloadFailure::Other(format!("服务器返回无效范围：HTTP {status}")));
                            }
                            if partial.exists() { fs::remove_file(&partial).map_err(|e| e.to_string())?; }
                            restarted = true;
                            continue;
                        }
                        if status.is_server_error() {
                            return Err(DownloadFailure::Network(format!("HTTP {status}")));
                        }
                        if status != reqwest::StatusCode::OK && status != reqwest::StatusCode::PARTIAL_CONTENT {
                            return Err(DownloadFailure::Other(format!("HTTP {status}")));
                        }
                        // 200 表示源不支持 Range；必须截断，不能把全文件追加到半成品。
                        let append = status == reqwest::StatusCode::PARTIAL_CONTENT && received > 0;
                        if !append { received = 0; }
                        if response.content_length().is_some_and(|n| n > size - received) {
                            return Err(DownloadFailure::Other(download_integrity_error(&partial, "下载文件超过锁定大小，拒绝启用")));
                        }
                        let mut file = fs::OpenOptions::new().write(true).create(true).append(append).truncate(!append)
                            .open(&partial).map_err(|e| e.to_string())?;
                        let stage = format!("{} {}", if append { "继续下载" } else { "下载" }, path.file_name().unwrap_or_default().to_string_lossy());
                        report(task, step, &stage, received, size, sink);
                        let mut last = Instant::now();
                        while let Some(bytes) = cancellable(response.chunk(), task).await? {
                            if bytes.len() as u64 > size - received {
                                drop(file);
                                return Err(DownloadFailure::Other(download_integrity_error(&partial, "下载文件超过锁定大小，拒绝启用")));
                            }
                            file.write_all(&bytes).map_err(|e| e.to_string())?;
                            received += bytes.len() as u64;
                            // 只限制连续无进展的重试；本次写入新字节后恢复重试额度。
                            if !bytes.is_empty() { retries = 0; }
                            if last.elapsed() > Duration::from_millis(180) {
                                report(task, step, &stage, received, size, sink);
                                last = Instant::now();
                            }
                        }
                        file.sync_all().map_err(|e| e.to_string())?;
                        // CDN 可正常结束较短的 206/200；保留字节并按网络中断续传。
                        if received < size {
                            return Err(DownloadFailure::Network(format!("下载连接提前结束：已接收 {received}/{size} 字节")));
                        }
                        return Ok::<_, DownloadFailure>(());
                    }
                }.await;
                match attempt {
                    Ok(()) => break,
                    Err(DownloadFailure::Other(error)) => return Err(error),
                    Err(DownloadFailure::Network(error)) => {
                        if retries == 3 { return Err(error); }
                        let delay = [2, 5, 10][retries];
                        retries += 1;
                        report(task, step, &format!("网络中断，第 {retries} 次重试"), partial_len()?, size, sink);
                        let wait = tokio::time::sleep(Duration::from_secs(delay));
                        tokio::pin!(wait);
                        loop {
                            task.check()?;
                            if tokio::time::timeout(Duration::from_millis(100), wait.as_mut()).await.is_ok() { break; }
                        }
                    }
                }
            }
            Ok::<_, String>(())
        })?;
    }
    report(task, step, "校验 SHA-256", partial_len()?, size, sink);
    if !verify(&partial, size, hash, Some(task))? {
        return Err(download_integrity_error(&partial, "文件大小或 SHA-256 不符，未启用部件识别"));
    }
    task.check()?;
    fs::rename(&partial, path).map_err(|e| e.to_string())
}

/// 每次子进程均原子加入独有 Windows Job；只轮询本任务取消标记。
fn process(
    exe: &Path,
    args: &[String],
    cwd: &Path,
    env: &[(String, String)],
    task: &Task,
    timeout: Duration,
    memory: Option<u64>,
    sink: &impl Fn(Progress),
    step: u8,
) -> Result<(), String> {
    use crate::media_process::{spawn_media_with_options, MediaPipes, MediaSpawnOptions};
    task.check()?;
    let values: Vec<_> = env.iter().map(|(k, v)| (k.as_str(), v.as_str())).collect();
    let limit = memory
        .map(usize::try_from)
        .transpose()
        .map_err(|_| "部件识别内存上限超出系统范围")?;
    let mut child = spawn_media_with_options(
        exe.to_str().ok_or("程序路径不是有效 Unicode")?,
        args,
        MediaPipes::Both,
        MediaSpawnOptions {
            cwd: Some(cwd),
            env_overrides: &values,
            job_memory_limit: limit,
        },
    )
    .map_err(|e| format!("无法启动部件识别子进程：{e}"))?;
    let (tx, rx) = std::sync::mpsc::sync_channel::<String>(64);
    let reader = |pipe: Option<File>, sender: Option<std::sync::mpsc::SyncSender<String>>| {
        std::thread::spawn(move || {
            use std::io::{BufRead, BufReader};
            let mut kept = String::new();
            if let Some(pipe) = pipe {
                let mut reader = BufReader::new(pipe);
                let mut buffer = Vec::new();
                loop {
                    buffer.clear();
                    match reader.by_ref().take(16384).read_until(b'\n', &mut buffer) {
                        Ok(0) | Err(_) => break,
                        _ => {}
                    }
                    let line = String::from_utf8_lossy(&buffer);
                    if let Some(sender) = &sender {
                        let _ = sender.try_send(line.to_string());
                    }
                    if kept.len() < 128 * 1024 {
                        kept.push_str(&line);
                    }
                }
            }
            kept
        })
    };
    let out = reader(child.stdout.take(), Some(tx));
    let err = reader(child.stderr.take(), None);
    let deadline = Instant::now() + timeout;
    let result = loop {
        while let Ok(line) = rx.try_recv() {
            if let Ok(v) = serde_json::from_str::<Value>(&line) {
                if let Some(stage) = v["stage"].as_str() {
                    report(task, step, stage, 0, 0, sink);
                }
            }
        }
        if let Err(e) = task.check() {
            let _ = child.kill();
            let _ = child.wait();
            break Err(e);
        }
        if Instant::now() >= deadline {
            let _ = child.kill();
            let _ = child.wait();
            break Err("部件识别处理超时，已终止本任务 Job".into());
        }
        match child.try_wait() {
            Ok(Some(status)) => {
                break if status.success() {
                    Ok(())
                } else {
                    Err(format!("部件识别子进程失败（退出码 {:?}）", status.code()))
                }
            }
            Ok(None) => {}
            Err(e) => {
                let _ = child.kill();
                let _ = child.wait();
                break Err(format!("无法等待部件子进程：{e}"));
            }
        }
        std::thread::sleep(Duration::from_millis(80));
    };
    drop(child);
    let _ = out.join();
    let stderr = err.join().unwrap_or_default();
    result.map_err(|e| {
        format!(
            "{e}：{}",
            stderr
                .lines()
                .rev()
                .take(3)
                .collect::<Vec<_>>()
                .join(" ")
                .chars()
                .take(600)
                .collect::<String>()
        )
    })?;
    task.check()
}

fn temporary_base() -> Result<PathBuf, String> {
    let mut base = std::env::var_os("TMPDIR")
        .or_else(|| std::env::var_os("TEMP"))
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir);
    #[cfg(windows)]
    if !base
        .to_string_lossy()
        .to_ascii_lowercase()
        .starts_with("g:")
    {
        // 从系统快捷方式启动时也遵守 G 盘偏好，不要求用户修改全局 TEMP。
        base = PathBuf::from("G:/CodexData/tmp");
    }
    Ok(base.join("momo-vector-parts"))
}
struct Scratch(PathBuf);
impl Scratch {
    fn new(task: &Task) -> Result<Self, String> {
        let base = temporary_base()?;
        fs::create_dir_all(&base).map_err(|e| e.to_string())?;
        let path = bounded(&base, &task.id)?;
        fs::create_dir(&path).map_err(|e| format!("无法建立独立部件任务目录：{e}"))?;
        Ok(Self(path))
    }
}
impl Drop for Scratch {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}
fn environment(root: &Path, temp: &Path, direct: bool) -> Result<Vec<(String, String)>, String> {
    let mut env = Vec::new();
    for (key, path) in [
        ("UV_PYTHON_INSTALL_DIR", bounded(root, "python")?),
        ("UV_CACHE_DIR", bounded(root, "cache/uv")?),
        ("HF_HOME", bounded(root, "cache/hf")?),
    ] {
        env.push((key.into(), path.to_string_lossy().into()));
    }
    for key in ["TEMP", "TMP", "TMPDIR"] {
        env.push((key.into(), temp.to_string_lossy().into()));
    }
    env.extend(
        [
            ("UV_PYTHON_PREFERENCE", "only-managed"),
            ("UV_PYTHON_INSTALL_BIN", "false"),
            ("UV_PYTHON_INSTALL_REGISTRY", "false"),
            ("PYTHONUTF8", "1"),
            ("PYTHONDONTWRITEBYTECODE", "1"),
            ("PYTHONNOUSERSITE", "1"),
            ("PYTHONPATH", ""),
            ("PYTHONHOME", ""),
            ("HF_HUB_OFFLINE", "1"),
            ("TRANSFORMERS_OFFLINE", "1"),
            ("TOKENIZERS_PARALLELISM", "false"),
        ]
        .map(|(k, v)| (k.into(), v.into())),
    );
    if direct {
        for key in [
            "HTTP_PROXY",
            "HTTPS_PROXY",
            "ALL_PROXY",
            "http_proxy",
            "https_proxy",
            "all_proxy",
        ] {
            env.push((key.into(), "".into()));
        }
        env.push(("NO_PROXY".into(), "*".into()));
        env.push(("no_proxy".into(), "*".into()));
    } else if std::env::var_os("HTTPS_PROXY").is_none() && std::env::var_os("https_proxy").is_none()
    {
        let proxy = crate::sysproxy::get_system_proxy();
        if proxy.enabled {
            if let Some(server) = proxy.server {
                if !server.contains([';', '=']) {
                    let url = if server.contains("://") {
                        server
                    } else {
                        format!("http://{server}")
                    };
                    env.push(("HTTPS_PROXY".into(), url.clone()));
                    env.push(("HTTP_PROXY".into(), url));
                }
            }
        }
    }
    Ok(env)
}
fn inventory(
    root: &Path,
    relative: &str,
    task: &Task,
    files: &mut Vec<LockedFile>,
) -> Result<(), String> {
    task.check()?;
    if is_uv_python_junction(root, relative)? {
        return Ok(());
    }
    let path = bounded(root, relative)?;
    if path.is_dir() {
        for entry in fs::read_dir(&path).map_err(|e| e.to_string())? {
            let entry = entry.map_err(|e| e.to_string())?;
            let name = entry
                .file_name()
                .to_str()
                .ok_or("安装文件名无效")?
                .to_string();
            if name != "__pycache__" {
                inventory(root, &format!("{relative}/{name}"), task, files)?;
            } else {
                bounded(root, &format!("{relative}/{name}"))?;
            }
        }
    } else {
        let mut file = File::open(&path).map_err(|e| e.to_string())?;
        let size = file.metadata().map_err(|e| e.to_string())?.len();
        let mut hash = Sha256::new();
        let mut buffer = [0u8; 128 * 1024];
        loop {
            task.check()?;
            let n = file.read(&mut buffer).map_err(|e| e.to_string())?;
            if n == 0 {
                break;
            }
            hash.update(&buffer[..n]);
        }
        files.push(LockedFile {
            file: relative.into(),
            size,
            sha256: format!("{:x}", hash.finalize()),
            mtime: Some(file_mtime(&file.metadata().map_err(|e| e.to_string())?)?),
        });
    }
    Ok(())
}
#[derive(Serialize, Deserialize)]
struct Checkpoint {
    fingerprint: String,
    files: Vec<LockedFile>,
}
fn checkpoint_valid(root: &Path, name: &str, task: &Task) -> Result<bool, String> {
    let checkpoint: Option<Checkpoint> = fs::read(bounded(root, name)?)
        .ok()
        .and_then(|v| serde_json::from_slice(&v).ok());
    let Some(checkpoint) = checkpoint else {
        return Ok(false);
    };
    if checkpoint.fingerprint != fingerprint() || checkpoint.files.is_empty() {
        return Ok(false);
    }
    for file in checkpoint.files {
        if !verify(
            &bounded(root, &file.file)?,
            file.size,
            &file.sha256,
            Some(task),
        )? {
            return Ok(false);
        }
    }
    Ok(true)
}
fn save_checkpoint(root: &Path, name: &str, subdir: &str, task: &Task) -> Result<(), String> {
    let mut files = Vec::new();
    inventory(root, subdir, task, &mut files)?;
    atomic_write(
        &bounded(root, name)?,
        &serde_json::to_vec(&Checkpoint {
            fingerprint: fingerprint(),
            files,
        })
        .map_err(|e| e.to_string())?,
    )
}
fn worker(
    root: &Path,
    output: &Path,
    input: Option<&Path>,
    task: &Task,
    memory: Option<u64>,
    sink: &impl Fn(Progress),
) -> Result<Value, String> {
    let mut args = vec![bounded(root, "worker.py")?.to_string_lossy().into_owned()];
    if let Some(input) = input {
        args.push(input.to_string_lossy().into());
    } else {
        args.push("--self-test".into());
    }
    args.push(output.to_string_lossy().into());
    let result = process(
        &bounded(root, "runtime/Scripts/python.exe")?,
        &args,
        root,
        &environment(root, output, false)?,
        task,
        DETECT_TIMEOUT,
        memory,
        sink,
        6,
    );
    let value: Value = fs::read(output.join("result.json"))
        .ok()
        .and_then(|v| serde_json::from_slice(&v).ok())
        .unwrap_or(Value::Null);
    task.check()?;
    if let Some(error) = value["error"].as_str() {
        return Err(error.into());
    }
    result?;
    if !value.is_object()
        || value["modelVersion"] != model_version(&lock()?)
        || value["lockSha256"] != digest(LOCK.as_bytes())
    {
        return Err("部件识别结果版本不符或缺失".into());
    }
    Ok(value)
}
fn install(
    root: &Path,
    source: &str,
    task: &Task,
    direct: bool,
    sink: &impl Fn(Progress),
) -> Result<Status, String> {
    let _operation = OPERATIONS
        .try_lock()
        .map_err(|_| "已有部件任务正在执行，请等待或取消")?;
    let _check = STATUS_CHECK.lock().map_err(|_| "部件状态检查锁不可用")?;
    let data = lock()?;
    let index = data
        .packages
        .indexes
        .get(source)
        .ok_or("下载源只能选择 official 或 mirror")?;
    task.check()?;
    fs::create_dir_all(root).map_err(|e| e.to_string())?;
    reject_link(root)?;
    // 旧成功标记在首次改写前移除；任何失败都不能留下已安装假状态。
    let registry = bounded(root, "registry.json")?;
    if registry.exists() {
        fs::remove_file(registry).map_err(|e| e.to_string())?;
    }
    for (name, bytes) in [
        ("worker.py", WORKER.as_bytes()),
        ("runtime-lock.json", LOCK.as_bytes()),
        ("requirements-lock.txt", REQUIREMENTS.as_bytes()),
    ] {
        atomic_write(&bounded(root, name)?, bytes)?;
    }
    let scratch = Scratch::new(task)?;
    let env = environment(root, &scratch.0, direct)?;
    let zip_path = bounded(root, &format!("downloads/uv-{}.zip", data.uv.version))?;
    report(task, 1, "下载 uv", 0, data.uv.size, sink);
    download(
        &data.uv.url,
        &zip_path,
        data.uv.size,
        &data.uv.sha256,
        task,
        direct,
        1,
        sink,
    )?;
    let mut zip = zip::ZipArchive::new(File::open(zip_path).map_err(|e| e.to_string())?)
        .map_err(|e| e.to_string())?;
    let mut extracted = false;
    for i in 0..zip.len() {
        task.check()?;
        let mut file = zip.by_index(i).map_err(|e| e.to_string())?;
        let name = file.enclosed_name().ok_or("uv 压缩包含越界路径")?;
        if name
            .file_name()
            .is_some_and(|s| s == data.uv.binary.as_str())
        {
            if file.size() > 100_000_000
                || file.unix_mode().is_some_and(|m| m & 0o170000 == 0o120000)
            {
                return Err("uv 压缩包内容异常".into());
            }
            let mut bytes = Vec::new();
            file.read_to_end(&mut bytes).map_err(|e| e.to_string())?;
            let uv = bounded(root, "uv/uv.exe")?;
            if !verify(&uv, bytes.len() as u64, &digest(&bytes), Some(task))? {
                atomic_write(&uv, &bytes)?;
            }
            extracted = true;
            break;
        }
    }
    if !extracted {
        return Err("锁定 uv 包缺少运行程序".into());
    }
    let uv = bounded(root, "uv/uv.exe")?;
    let run = |args: Vec<String>, step, stage: &str| {
        report(task, step, stage, 0, 0, sink);
        process(
            &uv,
            &args,
            root,
            &env,
            task,
            Duration::from_secs(1800),
            None,
            sink,
            step,
        )
    };
    let python_valid = checkpoint_valid(root, "checkpoints/python.json", task)?;
    if !python_valid {
        run(
            vec![
                "python".into(),
                "install".into(),
                data.python.version.clone(),
                "--no-bin".into(),
                "--no-registry".into(),
                "--reinstall".into(),
            ],
            2,
            "安装锁定 Python（仅安装目录）",
        )?;
        save_checkpoint(root, "checkpoints/python.json", "python", task)?;
    } else {
        report(task, 2, "Python 校验通过，跳过安装", 0, 0, sink);
    }
    let runtime = bounded(root, "runtime")?;
    // --allow-existing 保留完整包供 uv 按哈希续装，同时修复缺失的解释器。
    let packages_valid = python_valid
        && venv_home_matches(root, &data)?
        && checkpoint_valid(root, "checkpoints/packages.json", task)?;
    if !packages_valid {
        run(
            vec![
                "venv".into(),
                "--allow-existing".into(),
                "--python".into(),
                locked_python(root, &data)?.to_string_lossy().into_owned(),
                runtime.to_string_lossy().into(),
            ],
            3,
            "准备独立 Python 环境",
        )?;
        if !venv_home_matches(root, &data)? {
            return Err("虚拟环境未使用锁定的完整 Python 路径".into());
        }
    } else {
        report(task, 3, "独立环境校验通过", 0, 0, sink);
    }
    let mut args = vec![
        "pip".into(),
        "install".into(),
        "--python".into(),
        bounded(root, "runtime/Scripts/python.exe")?
            .to_string_lossy()
            .into(),
        "--require-hashes".into(),
        "--no-deps".into(),
        "--reinstall".into(),
        "-r".into(),
        bounded(root, &data.packages.lock_file)?
            .to_string_lossy()
            .into(),
        "--index-url".into(),
        index.index_url.clone(),
        "--index-strategy".into(),
        data.packages.index_strategy.clone(),
    ];
    if let Some(url) = &index.extra_index_url {
        args.extend(["--extra-index-url".into(), url.clone()]);
    }
    if let Some(url) = &index.find_links {
        args.extend(["--find-links".into(), url.clone()]);
    }
    if !packages_valid {
        run(args, 4, "安装已锁定依赖（校验哈希，可复用下载缓存）")?;
        save_checkpoint(root, "checkpoints/packages.json", "runtime", task)?;
    } else {
        report(task, 4, "依赖校验通过，跳过安装", 0, 0, sink);
    }
    for model in &data.models {
        let template = model
            .urls
            .get(source)
            .and_then(Value::as_str)
            .ok_or("模型下载源缺失")?;
        for file in &model.files {
            task.check()?;
            let target = bounded(
                root,
                &format!("models/{}/{}", model.repo.replace('/', "_"), file.file),
            )?;
            download(
                &template.replace("{file}", &file.file),
                &target,
                file.size,
                &file.sha256,
                task,
                direct,
                5,
                sink,
            )?;
        }
    }
    report(task, 6, "离线加载、推理自检及内存测量", 0, 0, sink);
    let result = worker(root, &scratch.0, None, task, None, sink)?;
    let peak = result["memory"]["peakCommitBytes"]
        .as_u64()
        .filter(|v| *v > 0)
        .ok_or("无法测得 Windows 提交内存峰值，未启用识别")?;
    let memory = peak
        .checked_mul(2)
        .filter(|n| *n <= isize::MAX as u64)
        .ok_or("实测内存峰值超出可用范围")?;
    report(task, 7, "核验安装清单并登记", 0, 0, sink);
    let mut files = Vec::new();
    for name in [
        "uv",
        "python",
        "runtime",
        "worker.py",
        "runtime-lock.json",
        "requirements-lock.txt",
        "models",
    ] {
        inventory(root, name, task, &mut files)?;
    }
    let registry = Registry {
        schema_version: 1,
        fingerprint: fingerprint(),
        model_version: model_version(&data),
        job_memory_limit: memory,
        measured_peak_commit: peak,
        files,
    };
    task.check()?;
    atomic_write(
        &bounded(root, "registry.json")?,
        &serde_json::to_vec_pretty(&registry).map_err(|e| e.to_string())?,
    )?;
    report(task, 7, "安装完成", 1, 1, sink);
    make_status("installed", None, Some(memory), None)
}

fn detect(root: &Path, png: &[u8], task: &Task, sink: &impl Fn(Progress)) -> Result<Value, String> {
    let _operation = OPERATIONS
        .try_lock()
        .map_err(|_| "已有部件安装或识别任务正在执行")?;
    task.check()?;
    let status = check_status_for_task(root, false, Some(task))?;
    if status.state != "installed" {
        return Err(format!(
            "部件识别不可用：{}",
            status.message.unwrap_or(status.state)
        ));
    }
    if png.len() > 100_000_000 || !png.starts_with(b"\x89PNG\r\n\x1a\n") {
        return Err("部件识别只接受不超过 100MB 的 PNG".into());
    }
    let decoder = image::ImageReader::new(std::io::Cursor::new(png))
        .with_guessed_format()
        .map_err(|e| e.to_string())?;
    let (width, height) = decoder
        .into_dimensions()
        .map_err(|e| format!("PNG 无法读取：{e}"))?;
    if width == 0 || height == 0 || u64::from(width) * u64::from(height) > 16_777_216 {
        return Err("部件识别图片超过 16MP 或尺寸无效".into());
    }
    let scratch = Scratch::new(task)?;
    let input = scratch.0.join("source.png");
    fs::write(&input, png).map_err(|e| e.to_string())?;
    let mut result = worker(
        root,
        &scratch.0,
        Some(&input),
        task,
        status.job_memory_limit,
        sink,
    )?;
    if result["width"] != width || result["height"] != height {
        return Err("识别结果尺寸与原图不符".into());
    }
    let detections = result["detections"]
        .as_array_mut()
        .ok_or("识别结果缺少部件列表")?;
    if detections.len() > 256
        || detections.len() as u64 * u64::from(width) * u64::from(height) > 256 * 1024 * 1024
    {
        return Err("部件检测数量超出预算".into());
    }
    let mut bytes = 0usize;
    for item in detections {
        if item["mask"]["format"] == "png" {
            let name = item["mask"]["file"].as_str().ok_or("掩码文件名无效")?;
            let path = bounded(&scratch.0, name)?;
            let png = fs::read(path).map_err(|e| e.to_string())?;
            bytes += png.len();
            if bytes > 32 * 1024 * 1024 {
                return Err("部件掩码超过传输预算".into());
            }
            use base64::Engine;
            item["mask"] = json!({"format":"png","base64":base64::engine::general_purpose::STANDARD.encode(png)});
        }
    }
    task.check()?;
    Ok(result)
}
#[tauri::command]
pub async fn vector_parts_status(
    app: tauri::AppHandle,
    full: Option<bool>,
    task_id: Option<String>,
) -> Result<Status, String> {
    let root = root(&app)?;
    let installing = TASKS
        .lock()
        .map_err(|_| "部件任务锁不可用")?
        .active
        .values()
        .any(|(_, install)| *install);
    tauri::async_runtime::spawn_blocking(move || {
        if full.unwrap_or(false) {
            let task = Task::start(task_id.ok_or("完整校验缺少任务 ID")?, false)?;
            let _operation = OPERATIONS
                .try_lock()
                .map_err(|_| "请先等待部件安装或识别完成")?;
            check_status_mode(&root, installing, Some(&task), &lock()?, true, &|event| {
                let _ = app.emit("vector-parts-progress", event);
            })
        } else {
            check_status(&root, installing)
        }
    })
    .await
    .map_err(|e| format!("部件识别状态线程失败：{e}"))?
    .map_err(|e| format!("部件识别状态检查失败：{e}"))
}
#[tauri::command]
pub async fn vector_parts_install(
    app: tauri::AppHandle,
    task_id: String,
    source: String,
    direct_all: Option<bool>,
) -> Result<Status, String> {
    let root = root(&app)?;
    let task = Task::start(task_id, true)?;
    tauri::async_runtime::spawn_blocking(move || {
        install(
            &root,
            &source,
            &task,
            direct_all.unwrap_or(false),
            &|event| {
                let _ = app.emit("vector-parts-progress", event);
            },
        )
    })
    .await
    .map_err(|e| format!("部件识别安装线程失败：{e}"))?
    .map_err(|e| if e == "已取消部件识别任务" || e.starts_with("部件模型下载失败：") { e } else { format!("部件识别安装失败：{e}") })
}
#[tauri::command]
pub async fn vector_parts_detect(
    app: tauri::AppHandle,
    task_id: String,
    png: Vec<u8>,
) -> Result<Value, String> {
    let root = root(&app)?;
    let task = Task::start(task_id, false)?;
    tauri::async_runtime::spawn_blocking(move || {
        detect(&root, &png, &task, &|event| {
            let _ = app.emit("vector-parts-progress", event);
        })
    })
    .await
    .map_err(|e| format!("部件识别线程失败：{e}"))?
    .map_err(|e| format!("部件识别失败：{e}"))
}
#[tauri::command]
pub async fn vector_parts_uninstall(app: tauri::AppHandle) -> Result<Status, String> {
    let root = root(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let _operation = OPERATIONS
            .try_lock()
            .map_err(|_| "请先取消或等待本地部件任务，再卸载")?;
        {
            let _check = STATUS_CHECK.lock().map_err(|_| "部件状态检查锁不可用")?;
            uninstall_root(&root)?;
        }
        check_status(&root, false)
    })
    .await
    .map_err(|e| format!("部件识别卸载线程失败：{e}"))?
    .map_err(|e| format!("部件识别卸载失败：{e}"))
}

fn uninstall_root(root: &Path) -> Result<(), String> {
    reject_link(root)?;
    if root.file_name() != Some(std::ffi::OsStr::new("vector-parts")) {
        return Err("卸载目录无效".into());
    }
    if root.exists() {
        // Windows 的 remove_dir_all 删除联结本身，不递归进入目标。
        fs::remove_dir_all(root).map_err(|e| format!("卸载失败：{e}"))?;
    }
    Ok(())
}

#[cfg(test)]
#[path = "vector_parts_tests.rs"]
mod tests;
