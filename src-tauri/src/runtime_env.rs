//! 本机运行环境只读检测。慢速磁盘、驱动查询和外部工具均不占用界面线程。
use serde::Serialize;
use std::{
    collections::HashMap,
    fs,
    io::Read,
    path::{Component, Path, PathBuf},
    process::{Command, Stdio},
    time::{Duration, Instant},
};
use tauri::Manager;

const MODEL: &str = "4xLocalSRPhoto_PULSE-64x8.onnx";
const MODEL_BYTES: u64 = 2_490_785;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeEnvSnapshot {
    gpu: Gpu,
    engines: Vec<Engine>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct Gpu {
    vendor: &'static str,
    name: String,
    vram_mb: u64,
    supports_direct_ml: bool,
    supports_cuda: bool,
}

impl Default for Gpu {
    fn default() -> Self {
        Self {
            vendor: "unknown",
            name: "未识别显卡".into(),
            vram_mb: 0,
            supports_direct_ml: false,
            supports_cuda: false,
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct Missing {
    id: &'static str,
    name: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    size_bytes: Option<u64>,
    optional: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct Engine {
    id: &'static str,
    name: &'static str,
    status: &'static str,
    source: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    detected_path: Option<PathBuf>,
    #[serde(skip_serializing_if = "Option::is_none")]
    version: Option<String>,
    summary: String,
    missing_items: Vec<Missing>,
    estimated_download_mb: u64,
}

impl Engine {
    fn new(id: &'static str, name: &'static str) -> Self {
        Self {
            id,
            name,
            status: "missing",
            source: "none",
            detected_path: None,
            version: None,
            summary: format!("未找到{name}"),
            missing_items: Vec::new(),
            estimated_download_mb: 0,
        }
    }
    fn found(&mut self, source: &'static str, path: PathBuf) {
        self.source = source;
        self.detected_path = Some(path);
        self.status = "ready";
        self.summary = format!("已找到{}", self.name);
    }
    fn need(&mut self, id: &'static str, name: &'static str, size: Option<u64>, optional: bool) {
        self.missing_items.push(Missing {
            id,
            name,
            size_bytes: size,
            optional,
        });
        if self.source != "none" {
            self.status = "partial";
        }
        if !optional {
            self.estimated_download_mb += size.unwrap_or(0).div_ceil(1024 * 1024);
        }
        self.summary = format!(
            "待补充：{}",
            self.missing_items
                .iter()
                .map(|item| item.name)
                .collect::<Vec<_>>()
                .join("、")
        );
    }
}

// 根和盘符只验证语法。先排除网络映射盘，再检查最终解析的位置，允许祖先 junction。
fn local(path: &Path) -> bool {
    if !path.is_absolute() || path.components().any(|c| matches!(c, Component::ParentDir)) {
        return false;
    }
    #[cfg(windows)]
    {
        use std::path::Prefix;
        let mut parts = path.components();
        let Some(Component::Prefix(prefix)) = parts.next() else {
            return false;
        };
        let (Prefix::Disk(drive) | Prefix::VerbatimDisk(drive)) = prefix.kind() else {
            return false;
        };
        if !matches!(parts.next(), Some(Component::RootDir)) {
            return false;
        }
        let kind = drive_type(drive);
        return matches!(kind, 2 | 3 | 6);
    }
    #[cfg(not(windows))]
    true
}

#[cfg(windows)]
fn drive_type(drive: u8) -> u32 {
    let wide = [drive as u16, 58, 92, 0];
    unsafe {
        windows::Win32::Storage::FileSystem::GetDriveTypeW(windows::core::PCWSTR(wide.as_ptr()))
    }
}

fn existing(path: &Path) -> Option<PathBuf> {
    if !local(path) || !matches!(path.components().next_back(), Some(Component::Normal(_))) {
        return None;
    }
    let resolved = path.canonicalize().ok()?;
    local(&resolved).then_some(resolved)
}
fn file(path: &Path) -> Option<PathBuf> {
    existing(path).filter(|p| p.is_file())
}
fn directory(path: &Path) -> Option<PathBuf> {
    existing(path).filter(|p| p.is_dir())
}
fn custom(paths: &HashMap<String, String>, id: &str) -> Option<PathBuf> {
    existing(Path::new(paths.get(id)?))
}

fn gpu() -> Gpu {
    let mut result = Gpu::default();
    let nvml = nvml_wrapper::Nvml::init().ok();
    #[cfg(windows)]
    {
        use ort::ep::ExecutionProvider;
        use windows::Win32::Graphics::Dxgi::{CreateDXGIFactory1, IDXGIFactory1};
        if let Ok(factory) = unsafe { CreateDXGIFactory1::<IDXGIFactory1>() } {
            let mut best = None;
            for i in 0..32 {
                let Ok(adapter) = (unsafe { factory.EnumAdapters1(i) }) else {
                    break;
                };
                let Ok(desc) = (unsafe { adapter.GetDesc1() }) else {
                    continue;
                };
                if desc.Flags & 2 != 0 {
                    continue;
                }
                if best.is_none() || desc.DedicatedVideoMemory as u64 > result.vram_mb * 1024 * 1024
                {
                    best = Some(i);
                    result.vendor = match desc.VendorId {
                        0x10de => "nvidia",
                        0x1002 | 0x1022 => "amd",
                        0x8086 => "intel",
                        _ => "unknown",
                    };
                    let n = desc
                        .Description
                        .iter()
                        .position(|&c| c == 0)
                        .unwrap_or(desc.Description.len());
                    result.name = String::from_utf16_lossy(&desc.Description[..n]);
                    result.vram_mb = desc.DedicatedVideoMemory as u64 / (1024 * 1024);
                }
            }
            if let Some(i) = best {
                // 与实际放大入口共用 ORT 全局环境，避免体检先运行时抢先初始化默认 CPU 环境。
                crate::model_cache::ensure_env();
                result.supports_direct_ml = ort::session::Session::builder()
                    .and_then(|mut s| {
                        ort::ep::DirectML::default()
                            .with_device_id(i as i32)
                            .register(&mut s)
                    })
                    .is_ok();
            }
        }
    }
    if let Some(nvml) = nvml {
        for index in 0..nvml.device_count().unwrap_or(0).min(32) {
            let Ok(dev) = nvml.device_by_index(index) else {
                continue;
            };
            let Ok(name) = dev.name() else { continue };
            if result.vendor == "unknown" {
                result.vendor = "nvidia";
                result.name = name.clone();
                result.vram_mb = dev
                    .memory_info()
                    .map(|m| m.total / (1024 * 1024))
                    .unwrap_or(0);
            }
            if result.name.eq_ignore_ascii_case(&name) {
                result.supports_cuda = dev.cuda_compute_capability().is_ok();
                break;
            }
        }
    }
    result
}

fn upscale(gpu: &Gpu, roots: Vec<(&'static str, PathBuf)>) -> Engine {
    let mut engine = Engine::new("gpuUpscale", "GPU 本地放大");
    for (source, root) in roots {
        let path = if root
            .file_name()
            .is_some_and(|n| n.eq_ignore_ascii_case(MODEL))
        {
            root
        } else {
            root.join(MODEL)
        };
        if let Some(model) =
            file(&path).filter(|p| fs::metadata(p).is_ok_and(|m| m.len() == MODEL_BYTES))
        {
            engine.found(source, model);
            break;
        }
    }
    if engine.source == "none" {
        engine.need(
            "localsr-photo-s",
            "LocalSR Photo S 模型",
            Some(MODEL_BYTES),
            false,
        );
    }
    if !gpu.supports_direct_ml {
        engine.need("directMl", "支持 DirectML 的显卡和驱动", None, false);
    }
    engine
}

// 输出只在退出后读取，管道写满或进程卡住时按同一时限终止。
fn output(program: &Path, args: &[&str], deadline: Instant) -> Option<String> {
    #[cfg(windows)]
    use std::os::windows::process::CommandExt;
    let deadline = deadline.min(Instant::now() + Duration::from_secs(2));
    if deadline <= Instant::now() {
        return None;
    }
    let mut cmd = Command::new(program);
    cmd.args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    #[cfg(windows)]
    cmd.creation_flags(0x08000000);
    let mut child = cmd.spawn().ok()?;
    loop {
        match child.try_wait() {
            Ok(Some(status)) => {
                if !status.success() {
                    return None;
                }
                let mut bytes = Vec::new();
                let stdout = child.stdout.take()?;
                // 有些启动器的后代会继承管道；只读已写入的字节，不能无限等待 EOF。
                #[cfg(windows)]
                let limit = {
                    use std::os::windows::io::AsRawHandle;
                    use windows::Win32::{Foundation::HANDLE, System::Pipes::PeekNamedPipe};
                    let mut available = 0;
                    unsafe {
                        PeekNamedPipe(
                            HANDLE(stdout.as_raw_handle()),
                            None,
                            0,
                            None,
                            Some(&mut available),
                            None,
                        )
                        .ok()?;
                    }
                    u64::from(available.min(64 * 1024))
                };
                #[cfg(not(windows))]
                let limit = 64 * 1024;
                stdout.take(limit).read_to_end(&mut bytes).ok()?;
                return Some(String::from_utf8_lossy(&bytes).into_owned());
            }
            Ok(None) if Instant::now() < deadline => std::thread::sleep(Duration::from_millis(15)),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return None;
            }
        }
    }
}

fn py_version(value: &str) -> Option<String> {
    let token = value
        .trim()
        .strip_prefix("Python ")?
        .split_whitespace()
        .next()?;
    let mut parts = token.split('.');
    if parts.next()? != "3" || !matches!(parts.next()?, "10" | "11" | "12" | "13") {
        return None;
    }
    Some(token.into())
}

fn path_entries() -> Vec<PathBuf> {
    std::env::var_os("PATH")
        .map(|v| {
            std::env::split_paths(&v)
                .take(128)
                .filter(|p| local(p))
                .collect()
        })
        .unwrap_or_default()
}
fn py_version_at(path: &Path, deadline: Instant) -> Option<(PathBuf, String)> {
    let path = file(path)?;
    if path
        .to_string_lossy()
        .to_ascii_lowercase()
        .contains("\\microsoft\\windowsapps\\")
    {
        return None;
    }
    let version = py_version(&output(&path, &["-I", "-S", "--version"], deadline)?)?;
    Some((path, version))
}
fn python_at(root: &Path, deadline: Instant) -> Option<(PathBuf, String)> {
    if root.is_file() {
        return py_version_at(root, deadline);
    }
    for relative in [
        "python.exe",
        "Scripts/python.exe",
        "install/python.exe",
        "bin/python3",
    ] {
        if let Some(v) = py_version_at(&root.join(relative), deadline) {
            return Some(v);
        }
    }
    for entry in fs::read_dir(root).ok()?.take(64).flatten() {
        if entry.file_name().to_string_lossy().starts_with("cpython-") {
            if let Some(v) = py_version_at(&entry.path().join("python.exe"), deadline) {
                return Some(v);
            }
        }
    }
    None
}

fn locate(name: &str, env_path: &[PathBuf], deadline: Instant) -> Vec<PathBuf> {
    #[cfg(windows)]
    if let Some(where_exe) = std::env::var_os("SystemRoot")
        .and_then(|r| file(&PathBuf::from(r).join("System32/where.exe")))
    {
        if let Some(out) = output(&where_exe, &[name], deadline) {
            let paths: Vec<_> = out
                .lines()
                .take(12)
                .filter_map(|p| file(Path::new(p.trim())))
                .collect();
            if !paths.is_empty() {
                return paths;
            }
        }
    }
    env_path
        .iter()
        .filter_map(|root| file(&root.join(name)))
        .take(12)
        .collect()
}

fn python(managed: &Path, custom: Option<PathBuf>, env_path: &[PathBuf]) -> Engine {
    let mut result = Engine::new("pythonCore", "Python 环境");
    let deadline = Instant::now() + Duration::from_secs(7);
    let mut partial = None;
    for (source, root) in [("custom", custom), ("managed", directory(managed))] {
        if let Some(root) = root {
            if let Some((path, version)) = python_at(&root, deadline) {
                result.found(source, path);
                result.version = Some(version);
                return result;
            }
            if partial.is_none()
                && (file(&root.join("uv.exe")).is_some()
                    || file(&root.join("python.exe")).is_some())
            {
                partial = Some((source, root));
            }
        }
    }
    let mut candidates = Vec::new();
    if let Some(uv) = locate("uv.exe", env_path, deadline).into_iter().next() {
        if let Some(out) = output(
            &uv,
            &[
                "python",
                "find",
                "--offline",
                "--no-python-downloads",
                "--system",
                ">=3.10,<3.14",
            ],
            deadline,
        ) {
            candidates.extend(out.lines().take(1).map(|p| PathBuf::from(p.trim())));
        }
        partial.get_or_insert(("system", uv));
    }
    if let Some(py) = locate("py.exe", env_path, deadline).into_iter().next() {
        if let Some(out) = output(&py, &["-0p"], deadline) {
            candidates.extend(out.lines().take(16).filter_map(|line| {
                let pos = line.find(":\\")?.checked_sub(1)?;
                line.get(pos..).map(|p| PathBuf::from(p.trim()))
            }));
        }
    }
    candidates.extend(locate("python.exe", env_path, deadline));
    for path in candidates {
        if let Some((path, version)) = py_version_at(&path, deadline) {
            result.found("system", path);
            result.version = Some(version);
            return result;
        }
    }
    if let Some((source, path)) = partial {
        result.found(source, path);
    }
    result.need(
        "python",
        "Python 3.10–3.13 解释器",
        Some(32 * 1024 * 1024),
        false,
    );
    result
}

fn media(managed: &Path, custom: Option<PathBuf>, env_path: &[PathBuf]) -> Engine {
    let mut result = Engine::new("mediaTools", "音视频工具");
    let mut roots = Vec::new();
    if let Some(path) = custom {
        if path.is_file() {
            if let Some(parent) = path.parent() {
                roots.push(("custom", parent.to_owned()));
            }
        } else {
            roots.push(("custom", path));
        }
    }
    roots.push(("managed", managed.join("media")));
    roots.push(("managed", managed.join("ffmpeg")));
    for path in env_path {
        roots.push(("system", path.clone()));
    }
    for path in [
        r"C:\ffmpeg",
        r"C:\Program Files\ffmpeg",
        r"C:\Program Files (x86)\ffmpeg",
    ] {
        roots.push(("system", PathBuf::from(path)));
    }
    if let Ok(path) = std::env::current_exe() {
        if let Some(parent) = path.parent() {
            roots.push(("system", parent.to_owned()));
        }
    }
    let mut ffmpeg = None;
    let mut ffprobe = None;
    for (source, root) in roots {
        for dir in [root.clone(), root.join("bin")] {
            if ffmpeg.is_none() {
                ffmpeg = file(&dir.join("ffmpeg.exe")).map(|p| (source, p));
            }
            if ffprobe.is_none() {
                ffprobe = file(&dir.join("ffprobe.exe")).map(|p| (source, p));
            }
        }
        if ffmpeg.is_some() && ffprobe.is_some() {
            break;
        }
    }
    if let Some((source, path)) = ffmpeg.as_ref().or(ffprobe.as_ref()) {
        result.found(source, path.clone());
    }
    if ffmpeg.is_none() {
        result.need("ffmpeg", "FFmpeg 转码器", Some(56 * 1024 * 1024), false);
    }
    if ffprobe.is_none() {
        result.need(
            "ffprobe",
            "FFprobe 媒体检测器",
            Some(36 * 1024 * 1024),
            false,
        );
    }
    result
}

#[cfg(windows)]
fn desktop_targets() -> Vec<PathBuf> {
    use windows::core::{Interface, PCWSTR};
    use windows::Win32::System::Com::*;
    use windows::Win32::UI::Shell::*;
    let mut roots = Vec::new();
    unsafe {
        if CoInitializeEx(None, COINIT_APARTMENTTHREADED).is_err() {
            return roots;
        }
        struct Guard;
        impl Drop for Guard {
            fn drop(&mut self) {
                unsafe { CoUninitialize() };
            }
        }
        let _guard = Guard;
        for folder in [FOLDERID_Desktop, FOLDERID_PublicDesktop] {
            let Ok(pointer) = SHGetKnownFolderPath(&folder, KF_FLAG_DONT_VERIFY, None) else {
                continue;
            };
            let path = PCWSTR(pointer.0).to_string();
            CoTaskMemFree(Some(pointer.0 as _));
            let Some(dir) = path.ok().and_then(|p| directory(Path::new(&p))) else {
                continue;
            };
            let Ok(entries) = fs::read_dir(dir) else {
                continue;
            };
            for entry in entries.take(128).flatten() {
                let path = entry.path();
                let name = entry.file_name().to_string_lossy().to_lowercase();
                if !name.ends_with(".lnk") {
                    continue;
                }
                let Some(path) = file(&path) else { continue };
                let Ok(link): Result<IShellLinkW, _> =
                    CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER)
                else {
                    continue;
                };
                let Ok(persist) = link.cast::<IPersistFile>() else {
                    continue;
                };
                use std::os::windows::ffi::OsStrExt;
                let wide: Vec<_> = path.as_os_str().encode_wide().chain(Some(0)).collect();
                let mut target = vec![0u16; 32768];
                if persist.Load(PCWSTR(wide.as_ptr()), STGM_READ).is_err()
                    || link.GetPath(&mut target, std::ptr::null_mut(), 0).is_err()
                {
                    continue;
                }
                let end = target.iter().position(|&v| v == 0).unwrap_or(target.len());
                let target = PathBuf::from(String::from_utf16_lossy(&target[..end]));
                let relevant =
                    |s: &str| s.contains("comfy") || s.contains("绘世") || s.contains("秋叶");
                if !relevant(&name) && !relevant(&target.to_string_lossy().to_lowercase()) {
                    continue;
                }
                if let Some(target) = existing(&target) {
                    if target.is_dir() {
                        roots.push(target);
                    } else if let Some(parent) = target.parent() {
                        roots.push(parent.to_owned());
                    }
                }
            }
        }
    }
    roots
}

fn comfy_at(root: &Path, source: &'static str, use_launcher: bool) -> Option<Engine> {
    let root = directory(root)?;
    let mut candidates = vec![root.clone()];
    let mut launcher_path = None;
    if use_launcher {
        for launcher in crate::comfy_launcher::discover(&root)
            .ok()?
            .into_iter()
            .take(128)
        {
            if launcher_path.is_none() {
                launcher_path = file(Path::new(&launcher.path));
            }
            let dir = launcher
                .direct_root
                .map(PathBuf::from)
                .or_else(|| Path::new(&launcher.path).parent().map(Path::to_owned));
            if let Some(dir) = dir {
                if !candidates.contains(&dir) {
                    candidates.push(dir);
                }
            }
        }
    }
    for candidate in candidates {
        for dir in [candidate.join("ComfyUI"), candidate.clone()] {
            if file(&dir.join("main.py")).is_none() {
                continue;
            }
            let mut result = Engine::new("comfyCore", "ComfyUI");
            result.found(source, dir.clone());
            if crate::comfy_launcher::direct_runtime(&candidate).is_none()
                && ![
                    "python.exe",
                    ".venv/Scripts/python.exe",
                    "venv/Scripts/python.exe",
                ]
                .iter()
                .any(|p| file(&dir.join(p)).is_some())
            {
                result.need("comfyPython", "独立启动用 Python 环境", None, true);
            }
            if file(&dir.join("custom_nodes/ComfyUI-KJNodes/__init__.py")).is_none() {
                result.need("kjNodes", "KJNodes 工作流插件", None, true);
            }
            let has_checkpoint = directory(&dir.join("models/checkpoints"))
                .and_then(|p| fs::read_dir(p).ok())
                .is_some_and(|entries| {
                    entries.take(128).flatten().any(|entry| {
                        let path = entry.path();
                        path.extension().is_some_and(|ext| {
                            ext.eq_ignore_ascii_case("safetensors")
                                || ext.eq_ignore_ascii_case("ckpt")
                        }) && file(&path)
                            .is_some_and(|p| fs::metadata(p).is_ok_and(|m| m.len() > 0))
                    })
                });
            if !has_checkpoint {
                result.need("checkpoint", "基础生图工作流的模型权重", None, true);
            }
            return Some(result);
        }
    }
    launcher_path.map(|path| {
        let mut partial = Engine::new("comfyCore", "ComfyUI");
        partial.found(source, path);
        partial.need("comfyMain", "启动器对应的 ComfyUI 程序目录", None, false);
        partial
    })
}

fn comfy(managed: &Path, configured: Option<PathBuf>, running: bool) -> Engine {
    if running {
        let mut result = Engine::new("comfyCore", "ComfyUI");
        result.status = "ready";
        result.source = "running_port";
        result.summary = "本机 ComfyUI 服务已在线".into();
        return result;
    }
    if let Some(root) = configured.as_ref() {
        if let Some(result) = comfy_at(root, "custom", true) {
            return result;
        }
    }
    for name in ["comfyui", "comfyCore", "comfy"] {
        if let Some(result) = comfy_at(&managed.join(name), "managed", true) {
            return result;
        }
    }
    #[cfg(windows)]
    if configured.is_none() {
        for root in desktop_targets() {
            if let Some(result) = comfy_at(&root, "system", true) {
                return result;
            }
        }
        for drive in b'A'..=b'Z' {
            if drive_type(drive) != 3 {
                continue;
            }
            let root = PathBuf::from(format!("{}:\\", drive as char));
            let Ok(entries) = fs::read_dir(root) else {
                continue;
            };
            for entry in entries.take(128).flatten() {
                if !entry.file_type().is_ok_and(|kind| kind.is_dir()) {
                    continue;
                }
                let path = entry.path();
                let name = entry.file_name().to_string_lossy().to_lowercase();
                let named = name.starts_with("comfyui") || name.starts_with("绘世");
                if named || file(&path.join("ComfyUI/main.py")).is_some() {
                    if let Some(result) = comfy_at(&path, "system", named) {
                        return result;
                    }
                }
            }
        }
    }
    let mut result = Engine::new("comfyCore", "ComfyUI");
    result.need(
        "comfyCore",
        "ComfyUI 核心程序",
        Some(160 * 1024 * 1024),
        false,
    );
    result
}

fn snapshot(
    data: PathBuf,
    resources: Option<PathBuf>,
    paths: HashMap<String, String>,
    directory: Option<String>,
    running: bool,
) -> RuntimeEnvSnapshot {
    let gpu = gpu();
    let runtimes = data.join("runtimes");
    let mut models = Vec::new();
    if let Some(dir) = custom(&paths, "gpuUpscale") {
        models.push(("custom", dir));
    }
    models.push(("managed", data.join("models")));
    if let Some(dir) = resources {
        models.push(("managed", dir.join("models")));
    }
    let env_path = path_entries();
    let comfy_dir = directory
        .map(PathBuf::from)
        .or_else(|| custom(&paths, "comfyCore"));
    let engines = vec![
        upscale(&gpu, models),
        python(
            &runtimes.join("python"),
            custom(&paths, "pythonCore"),
            &env_path,
        ),
        comfy(&runtimes, comfy_dir, running),
        media(&runtimes, custom(&paths, "mediaTools"), &env_path),
    ];
    RuntimeEnvSnapshot { gpu, engines }
}

#[tauri::command]
pub async fn runtime_env_detect(
    app: tauri::AppHandle,
    comfy_host: Option<String>,
    comfy_directory: Option<String>,
    custom_paths: Option<HashMap<String, String>>,
) -> Result<RuntimeEnvSnapshot, String> {
    let data = app
        .path()
        .app_data_dir()
        .map_err(|_| "无法定位应用数据目录")?;
    let resources = app.path().resource_dir().ok();
    let mut hosts = vec![comfy_host.unwrap_or_else(|| "http://127.0.0.1:8188".into())];
    for port in crate::comfy_launcher::managed_ports() {
        let host = format!("http://127.0.0.1:{port}");
        if !hosts.contains(&host) {
            hosts.push(host);
        }
    }
    let mut probes = tokio::task::JoinSet::new();
    for host in hosts {
        probes.spawn(async move { crate::comfy_launcher::online(&host).await });
    }
    let mut running = false;
    while let Some(probe) = probes.join_next().await {
        if matches!(probe, Ok(true)) {
            running = true;
            break;
        }
    }
    drop(probes);
    let task = tauri::async_runtime::spawn_blocking(move || {
        snapshot(
            data,
            resources,
            custom_paths.unwrap_or_default(),
            comfy_directory,
            running,
        )
    });
    tokio::time::timeout(Duration::from_secs(15), task)
        .await
        .map_err(|_| "本机环境检测超时，请检查磁盘或驱动状态")?
        .map_err(|_| "本机环境检测中断，请重试".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn runtime_env_snapshot_json_and_partial_capabilities() {
        let temp = std::env::temp_dir().join(format!("momo-env-{}", std::process::id()));
        let root = temp.join("ComfyUI");
        fs::create_dir_all(&root).unwrap();
        fs::write(root.join("main.py"), "# 夹具").unwrap();
        let gpu = Gpu::default();
        let partial = comfy_at(&root, "custom", false).unwrap();
        assert_eq!(partial.status, "partial");
        assert!(partial
            .missing_items
            .iter()
            .any(|v| v.id == "kjNodes" && v.optional));
        let engines = vec![
            upscale(&gpu, vec![]),
            Engine::new("pythonCore", "Python"),
            partial,
            Engine::new("mediaTools", "音视频"),
        ];
        let json = serde_json::to_value(RuntimeEnvSnapshot { gpu, engines }).unwrap();
        for key in [
            "vendor",
            "name",
            "vramMb",
            "supportsDirectMl",
            "supportsCuda",
        ] {
            assert!(json["gpu"].get(key).is_some(), "{key}");
        }
        for (item, id) in json["engines"].as_array().unwrap().iter().zip([
            "gpuUpscale",
            "pythonCore",
            "comfyCore",
            "mediaTools",
        ]) {
            assert_eq!(item["id"], id);
            for key in [
                "name",
                "status",
                "source",
                "summary",
                "missingItems",
                "estimatedDownloadMb",
            ] {
                assert!(item.get(key).is_some(), "{key}");
            }
        }
        assert_eq!(comfy(&temp, None, true).source, "running_port");
        assert!(existing(Path::new("G:")).is_none());
        assert_eq!(py_version("Python 3.13.1").as_deref(), Some("3.13.1"));
        assert!(py_version("Python 3.9.9").is_none());
        fs::remove_file(root.join("main.py")).unwrap();
        fs::remove_dir(root).unwrap();
        fs::remove_dir(temp).unwrap();
    }
}
