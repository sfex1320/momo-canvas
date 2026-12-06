//! 有界、只读的本机启动器发现；不执行脚本，不遍历模型或 Python 环境。
use std::{fs, io::{Read, Seek, SeekFrom, Write}, net::TcpListener, path::{Path, PathBuf}, sync::{Arc, Mutex, OnceLock}, time::{Duration, Instant}};
use crate::media_process::{spawn_media_with_options, MediaChild, MediaPipes, MediaSpawnOptions};
use crate::owned_process_cleanup::CLEANUP_LIMIT;
use serde::Serialize;
use tauri::Manager;

#[derive(Debug, Serialize)]
pub struct Launcher {
    pub(super) path: String,
    name: String,
    reason: String,
    port: Option<u16>,
    #[serde(rename = "directRoot")]
    pub(super) direct_root: Option<String>,
}

fn shell_path(path: &Path) -> String {
    let raw=path.to_string_lossy();
    if let Some(unc)=raw.strip_prefix(r"\\?\UNC\") {format!(r"\\{unc}")}
    else {raw.strip_prefix(r"\\?\").unwrap_or(&raw).to_owned()}
}

pub(super) fn direct_runtime(root: &Path) -> Option<(std::path::PathBuf,std::path::PathBuf)> {
    if !local_absolute(root) { return None; }
    let main=if root.join("ComfyUI/main.py").is_file(){root.join("ComfyUI/main.py")}else{root.join("main.py")};
    if !main.is_file(){return None;}
    ["python/python.exe","python_embeded/python.exe",".venv/Scripts/python.exe","venv/Scripts/python.exe","ComfyUI/.venv/Scripts/python.exe"]
        .into_iter().map(|p|root.join(p)).find(|p|p.is_file()).map(|python|(python,main))
}

fn configured_port(root: &Path) -> u16 {
    fs::File::open(root.join(".launcher/preference.json")).ok().and_then(|f| {
        let mut b = Vec::new();
        f.take(64 * 1024).read_to_end(&mut b).ok().map(|_| b)
    })
        .and_then(|b|serde_json::from_slice::<serde_json::Value>(&b).ok())
        .and_then(|j|j["args"]["port"].as_u64()).and_then(|p|u16::try_from(p).ok()).filter(|p|*p>0).unwrap_or(8188)
}

fn script_info(path: &Path) -> Option<(String, Option<u16>)> {
    let mut bytes = Vec::new();
    fs::File::open(path).ok()?.take(64 * 1024).read_to_end(&mut bytes).ok()?;
    let text = if bytes.starts_with(&[0xff, 0xfe]) {
        String::from_utf16_lossy(&bytes[2..].chunks_exact(2).map(|b| u16::from_le_bytes([b[0], b[1]])).collect::<Vec<_>>())
    } else { String::from_utf8_lossy(&bytes).into_owned() }.to_lowercase();
    let line = text.lines().find(|line| {
        let line = line.trim_start().trim_start_matches('@');
        !line.starts_with("rem ") && !line.starts_with("::") && !line.starts_with("echo ")
            && line.contains("main.py") && (line.contains("python") || line.contains("uv run"))
    })?;
    let port = line.split_once("--port").and_then(|(_, rest)| {
        let value = rest.trim_start_matches(|c: char| c.is_whitespace() || c == '=');
        value.split(|c: char| !c.is_ascii_digit()).next()?.parse::<u16>().ok().filter(|p| *p > 0)
    });
    Some(("脚本直接启动 ComfyUI".into(), port))
}

fn scan_dir(dir: &Path, out: &mut Vec<Launcher>, deadline: Instant) -> Result<(), String> {
    if Instant::now() >= deadline { return Ok(()); }
    if let Some((_,main))=direct_runtime(dir){
        out.push(Launcher{path:shell_path(&main),name:"直接启动 ComfyUI（完整节点）".into(),reason:"使用便携包自带 Python，无需操作启动器".into(),port:Some(configured_port(dir)),direct_root:Some(shell_path(dir))});
    }
    let entries = fs::read_dir(dir).map_err(|e| format!("无法读取 ComfyUI 目录：{e}"))?;
    for entry in entries.take(2048).flatten() {
        if Instant::now() >= deadline { break; }
        if !entry.file_type().map(|t| t.is_file()).unwrap_or(false) { continue; }
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().into_owned();
        let lower = name.to_lowercase();
        if ["update", "install", "uninstall", "更新", "安装", "修复", "卸载"].iter().any(|s| lower.contains(s)) { continue; }
        let ext = path.extension().unwrap_or_default().to_string_lossy().to_lowercase();
        let info = match ext.as_str() {
            "exe" | "lnk" if lower.contains("绘世") || lower.contains("comfyui") => Some(("ComfyUI 软件启动器".into(), None)),
            "bat" | "cmd" => script_info(&path).or_else(|| {
                let stem = path.file_stem()?.to_string_lossy().to_lowercase();
                let known = ["run_nvidia_gpu", "run_cpu", "run_amd_gpu", "run_intel_gpu", "run_nvidia_gpu_fast_fp16_accumulation"].contains(&stem.as_str());
                (known && (dir.join("ComfyUI/main.py").is_file() || dir.join("main.py").is_file()))
                    .then(|| ("便携版启动脚本".into(), None))
            }),
            _ => None,
        };
        if let Some((reason, port)) = info {
            // Windows Shell 启动不使用 canonicalize 产生的扩展路径前缀。
            let raw = path.to_string_lossy();
            let path = if let Some(unc) = raw.strip_prefix(r"\\?\UNC\") { format!(r"\\{unc}") }
                else { raw.strip_prefix(r"\\?\").unwrap_or(&raw).to_owned() };
            out.push(Launcher { path, name, reason, port, direct_root:None });
        }
    }
    Ok(())
}

pub(super) fn discover(root: &Path) -> Result<Vec<Launcher>, String> {
    let root = local_existing(root)?;
    if !root.is_dir() { return Err("请选择 ComfyUI 文件夹".into()); }
    let mut out = Vec::new();
    let deadline = Instant::now() + Duration::from_secs(2);
    scan_dir(&root, &mut out, deadline)?;
    // 用户常选到整合包内的源码目录，启动器实际位于它的上一层。
    if root.file_name().map(|n| n.to_string_lossy().eq_ignore_ascii_case("ComfyUI")).unwrap_or(false)
        && root.join("main.py").is_file() {
        if let Some(parent) = root.parent() { let _ = scan_dir(parent, &mut out, deadline); }
    }
    // 仅深入两层 ComfyUI 安装目录，不扫描任意子目录或符号链接。
    let mut dirs = vec![root];
    let mut remaining_dirs = 64;
    'scan: for _ in 0..2 {
        let mut next = Vec::new();
        for dir in dirs {
            for entry in fs::read_dir(&dir).into_iter().flatten().take(2048).flatten() {
                if remaining_dirs == 0 || Instant::now() >= deadline { break 'scan; }
                let name = entry.file_name().to_string_lossy().to_lowercase();
                if entry.file_type().map(|t| t.is_dir() && !t.is_symlink()).unwrap_or(false)
                    && (name.starts_with("comfyui") || name == ".launcher") {
                    let child = entry.path();
                    if !child.canonicalize().map(|p| p.starts_with(&dir)).unwrap_or(false) { continue; }
                    remaining_dirs -= 1;
                    let _ = scan_dir(&child, &mut out, deadline);
                    next.push(child);
                }
            }
        }
        dirs = next;
    }
    out.sort_by(|a, b| a.path.cmp(&b.path));
    out.dedup_by(|a, b| a.path.eq_ignore_ascii_case(&b.path));
    Ok(out)
}

#[tauri::command]
pub async fn comfy_launcher_discover(directory: String) -> Result<Vec<Launcher>, String> {
    tauri::async_runtime::spawn_blocking(move || discover(Path::new(&directory))).await.map_err(|e| e.to_string())?
}

fn local_absolute(path: &Path) -> bool {
    if !path.is_absolute() { return false; }
    #[cfg(windows)]
    {
        use std::path::{Component, Prefix};
        let mut parts = path.components();
        if !matches!(parts.next(), Some(Component::Prefix(p)) if matches!(p.kind(), Prefix::Disk(_) | Prefix::VerbatimDisk(_)))
            || !matches!(parts.next(), Some(Component::RootDir)) { return false; }
        if crate::comfy_sync::comfy_sync_path_kind(shell_path(path)) == "mapped_drive" { return false; }
    }
    true
}

fn local_existing(path: &Path) -> Result<PathBuf, String> {
    if !local_absolute(path) { return Err("请选择本机磁盘的完整绝对路径".into()); }
    let resolved = path.canonicalize().map_err(|_| "目录或文件不存在或当前不可访问")?;
    if !local_absolute(&resolved) { return Err("路径最终指向非本机磁盘".into()); }
    Ok(resolved)
}

fn stats_url(host: &str) -> Option<reqwest::Url> {
    let text = host.trim().trim_end_matches('/');
    let mut url = reqwest::Url::parse(&if text.contains("://") { text.to_owned() } else { format!("http://{text}") }).ok()?;
    if !matches!(url.scheme(), "http" | "https") || url.host().is_none() || !url.username().is_empty()
        || url.password().is_some() || url.query().is_some() || url.fragment().is_some() { return None; }
    url.set_path(&format!("{}/system_stats", url.path().trim_end_matches('/')));
    Some(url)
}

pub(super) async fn online(host: &str) -> bool {
    static CLIENT: OnceLock<Option<reqwest::Client>> = OnceLock::new();
    let Some(client) = CLIENT.get_or_init(|| reqwest::Client::builder().no_proxy()
        .redirect(reqwest::redirect::Policy::none()).timeout(Duration::from_millis(800)).build().ok()) else { return false; };
    let Some(url) = stats_url(host) else { return false; };
    let Ok(mut response) = client.get(url).send().await else { return false; };
    if !response.status().is_success() { return false; }
    let mut bytes = Vec::new();
    loop {
        match response.chunk().await {
            Ok(Some(chunk)) if bytes.len() + chunk.len() <= 256 * 1024 => bytes.extend_from_slice(&chunk),
            Ok(None) => break,
            _ => return false,
        }
    }
    serde_json::from_slice::<serde_json::Value>(&bytes).ok().is_some_and(|stats|
        stats["system"].is_object() && stats["devices"].is_array())
}

struct Session {
    root: PathBuf,
    cwd: PathBuf,
    port: u16,
    log: PathBuf,
    reader: Mutex<fs::File>,
}

#[derive(Default)]
struct Background {
    // 顺序即启动顺序。只有这里持有进程句柄；端口和 PID 从不用于终止进程。
    children: Vec<(Arc<Session>, MediaChild)>,
    last: Option<Arc<Session>>,
    epoch: u64,
    closing: bool,
}

fn background() -> &'static Mutex<Background> {
    static STATE: OnceLock<Mutex<Background>> = OnceLock::new();
    STATE.get_or_init(Default::default)
}

impl Background {
    fn reap(&mut self) {
        self.children.retain_mut(|(_, child)| !matches!(child.try_wait(), Ok(Some(_))));
    }
}

pub(super) fn managed_ports() -> Vec<u16> {
    let Ok(mut state) = background().lock() else { return vec![]; };
    state.reap();
    state.children.iter().rev().map(|(session, _)| session.port).collect()
}

fn available_port(requested: u16, reserved: &[u16]) -> Result<u16, String> {
    if requested == 0 { return Err("服务端口无效".into()); }
    std::iter::once(requested).chain(18188..18288).find(|port|
        !reserved.contains(port) && TcpListener::bind(("127.0.0.1", *port)).is_ok())
        .ok_or_else(|| "未找到可用的本地 ComfyUI 端口".into())
}

fn copy_log(mut pipe: impl Read + Send + 'static, mut output: fs::File) -> std::io::Result<()> {
    std::thread::Builder::new().name("comfy-log".into()).spawn(move || {
        let _ = std::io::copy(&mut pipe, &mut output);
    })?;
    Ok(())
}

fn create_log(preferred: &Path) -> Result<(PathBuf, fs::File), String> {
    use std::time::{SystemTime, UNIX_EPOCH};
    let now = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_nanos();
    let stem = preferred.file_stem().and_then(|s| s.to_str()).unwrap_or("comfy-startup");
    // 文件名已存在时独占新建，不覆盖用户文件，也不会跟随已有文件链接。
    for suffix in 0..64 {
        let path = if suffix == 0 { preferred.to_owned() } else {
            preferred.with_file_name(format!("{stem}-{now}-{suffix}.log"))
        };
        match fs::OpenOptions::new().create_new(true).append(true).open(&path) {
            Ok(file) => return Ok((path, file)),
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(format!("无法创建启动日志：{e}")),
        }
    }
    Err("无法分配新的启动日志".into())
}

fn start_direct(root: &Path, requested: u16, preferred_log: &Path) -> Result<(u32, PathBuf), String> {
    // 启动串行，避免两个新进程同时选中尚未监听的端口；磁盘与探活均在状态锁外。
    static START: Mutex<()> = Mutex::new(());
    let _serial = START.lock().map_err(|_| "启动状态不可用")?;
    let root = local_existing(root)?;
    let (epoch, reserved) = {
        let mut state = background().lock().map_err(|_| "启动状态不可用")?;
        if state.closing { return Err("应用正在退出".into()); }
        state.reap();
        if let Some((session, child)) = state.children.iter().find(|(s, _)| s.root == root) {
            return Ok((child.id(), session.log.clone()));
        }
        (state.epoch, state.children.iter().map(|(s,_)| s.port).collect::<Vec<_>>())
    };
    let (python, main) = direct_runtime(&root).ok_or("没有找到可直接启动的 Python 环境和 ComfyUI/main.py")?;
    let python = local_existing(&python)?;
    let main = local_existing(&main)?;
    let cwd = main.parent().ok_or("无法解析 ComfyUI 工作目录")?;
    let port = available_port(requested, &reserved)?;
    // 此处取得的读句柄只用于尾读；IPC 不接收任意日志路径。
    let (log, mut writer) = create_log(preferred_log)?;
    let reader = fs::File::open(&log).map_err(|e| format!("无法打开启动日志：{e}"))?;
    writeln!(writer, "启动 ComfyUI，端口 {port}，工作目录 {}", shell_path(cwd)).map_err(|e| format!("无法写入启动日志：{e}"))?;
    let stderr = writer.try_clone().map_err(|e| format!("无法打开运行日志：{e}"))?;
    let args = vec!["-u".into(), shell_path(&main), "--port".into(), port.to_string(), "--disable-auto-launch".into()];
    // 与媒体进程共用原子加入私有 Job 的启动器；Windows 同时设置 CREATE_NO_WINDOW。
    let mut child = spawn_media_with_options(&shell_path(&python), &args, MediaPipes::Both,
        MediaSpawnOptions { cwd: Some(cwd), ..Default::default() }).map_err(|e| format!("ComfyUI 启动失败：{e}"))?;
    let id = child.id();
    let pipes = child.stdout.take().zip(child.stderr.take()).ok_or_else(|| std::io::Error::other("无法取得日志管道"))
        .and_then(|(out, err)| { copy_log(out, writer)?; copy_log(err, stderr) });
    if let Err(e) = pipes {
        let _ = child.kill();
        let _ = child.wait();
        return Err(format!("无法记录 ComfyUI 日志：{e}"));
    }
    let mut state = background().lock().map_err(|_| "启动状态不可用")?;
    if state.closing || state.epoch != epoch {
        drop(state);
        let _ = child.kill();
        let _ = child.wait();
        return Err("启动期间已请求停止，已取消启动".into());
    }
    let session = Arc::new(Session { root, cwd: cwd.to_owned(), port, log: log.clone(), reader: Mutex::new(reader) });
    state.last = Some(session.clone());
    state.children.push((session, child));
    Ok((id, log))
}

#[tauri::command]
pub async fn comfy_launch_direct(app: tauri::AppHandle, directory: String, port: u16) -> Result<String, String> {
    let running = port != 0 && online(&format!("http://127.0.0.1:{port}")).await;
    let dir = app.path().app_data_dir().map_err(|e| format!("无法取得应用数据目录：{e}"))?;
    tauri::async_runtime::spawn_blocking(move || {
        fs::create_dir_all(&dir).map_err(|e| format!("无法创建日志目录：{e}"))?;
        if running {
            {
                let mut state = background().lock().map_err(|_| "启动状态不可用")?;
                state.reap();
                if let Some((s,_)) = state.children.iter().find(|(s,_)| s.port == port) { return Ok(shell_path(&s.log)); }
            }
            let (path, mut log) = create_log(&dir.join("comfy-connect.log"))?;
            writeln!(log, "已连接端口 {port} 上的外部 ComfyUI，进程由原启动方管理。")
                .map_err(|e| format!("无法写入连接日志：{e}"))?;
            return Ok(shell_path(&path));
        }
        start_direct(Path::new(&directory), port, &dir.join("comfy-startup.log")).map(|(_, log)| shell_path(&log))
    }).await.map_err(|e| format!("后台启动任务失败：{e}"))?
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ComfyBgStatus {
    managed: bool,
    pid: Option<u32>,
    port: Option<u16>,
    working_directory: Option<String>,
    online: bool,
    log_path: Option<String>,
}

#[tauri::command]
pub async fn comfy_bg_status(host: Option<String>) -> ComfyBgStatus {
    let endpoint = host.as_deref().and_then(stats_url);
    let requested = endpoint.as_ref().and_then(|url| url.port_or_known_default());
    let loopback = endpoint.as_ref().is_some_and(|url| matches!(url.host_str(), Some("127.0.0.1" | "[::1]" | "localhost")));
    let matches = |s: &Session| host.is_none() || (loopback && Some(s.port) == requested);
    let (owned, previous) = background().lock().ok().map(|mut state| {
        state.reap();
        let owned = state.children.iter().rev().find(|(s,_)| matches(s)).map(|(s, child)| (s.clone(), child.id()));
        (owned, state.last.as_ref().filter(|s| matches(s)).cloned())
    }).unwrap_or_default();
    let port = owned.as_ref().map(|(s,_)| s.port).or(requested).or_else(|| previous.as_ref().map(|s| s.port))
        .or(if host.is_none() { Some(8188) } else { None });
    let address = host.unwrap_or_else(|| format!("http://127.0.0.1:{}", port.unwrap_or(8188)));
    let online = online(&address).await;
    // 启动失败或刚停机时显示最近日志；外部实例在线时不会附上旧的托管记录。
    let session = owned.as_ref().map(|(s,_)| s).or_else(|| previous.as_ref().filter(|_| !online));
    ComfyBgStatus {
        managed: owned.is_some(), pid: owned.as_ref().map(|(_, pid)| *pid), port,
        working_directory: session.map(|s| shell_path(&s.cwd)),
        online, log_path: session.map(|s| shell_path(&s.log)),
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ComfyBgLogs { log_path: Option<String>, lines: Vec<String> }

fn tail_log(file: &mut fs::File, max_lines: usize) -> std::io::Result<Vec<String>> {
    let limit = max_lines.min(500);
    if limit == 0 { return Ok(Vec::new()); }
    let end = file.metadata()?.len();
    let start = end.saturating_sub(256 * 1024);
    file.seek(SeekFrom::Start(start))?;
    let mut tail = Vec::new();
    file.take(end - start).read_to_end(&mut tail)?;
    let text = String::from_utf8_lossy(&tail);
    let mut lines: Vec<_> = text.lines().rev().take(limit).map(str::to_owned).collect();
    lines.reverse();
    Ok(lines)
}

#[tauri::command]
pub async fn comfy_bg_logs(max_lines: Option<usize>) -> Result<ComfyBgLogs, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let session = {
            let mut state = background().lock().map_err(|_| "日志状态不可用")?;
            state.reap();
            state.children.last().map(|(s,_)| s).or(state.last.as_ref()).cloned()
        };
        let Some(session) = session else { return Ok(ComfyBgLogs { log_path: None, lines: vec![] }); };
        let mut file = session.reader.lock().map_err(|_| "启动日志不可用")?;
        let lines = tail_log(&mut file, max_lines.unwrap_or(120)).map_err(|e| format!("读取日志失败：{e}"))?;
        Ok(ComfyBgLogs { log_path: Some(shell_path(&session.log)), lines })
    }).await.map_err(|e| format!("日志读取任务失败：{e}"))?
}

fn stop_owned(closing: bool) -> bool {
    let deadline = Instant::now() + CLEANUP_LIMIT;
    let stopping = {
        let Ok(mut state) = background().lock() else { return false; };
        state.closing |= closing;
        state.epoch = state.epoch.wrapping_add(1);
        state.reap();
        if state.children.is_empty() { return false; }
        state.children.iter_mut().map(|(session, child)| {
            let _ = child.kill();
            session.clone()
        }).collect::<Vec<_>>()
    };
    // 沿用自有进程清理的总时限。在锁外等退出回执，期间新启动的会话保持独立。
    loop {
        {
            let Ok(mut state) = background().lock() else { return false; };
            state.reap();
            if !state.children.iter().any(|(s,_)| stopping.iter().any(|old| Arc::ptr_eq(old, s))) { return true; }
        }
        if Instant::now() >= deadline { return false; }
        std::thread::sleep(Duration::from_millis(5));
    }
}

pub(crate) fn stop_all() { stop_owned(true); }

#[tauri::command]
pub async fn comfy_bg_stop() -> bool {
    tauri::async_runtime::spawn_blocking(|| stop_owned(false)).await.unwrap_or(false)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn background_log_tail_is_bounded_and_handles_unicode() {
        let path = std::env::temp_dir().join(format!("momo-comfy-tail-{}.log", std::process::id()));
        let mut contents = "x".repeat(300 * 1024);
        for i in 1..=610 { contents.push_str(&format!("\r\n启动行 {i}")); }
        fs::write(&path, contents).unwrap();
        let mut file = fs::File::open(&path).unwrap();
        assert_eq!(tail_log(&mut file, 2).unwrap(), ["启动行 609", "启动行 610"]);
        assert!(tail_log(&mut file, 0).unwrap().is_empty());
        let capped = tail_log(&mut file, 900).unwrap();
        assert_eq!(capped.len(), 500);
        assert_eq!(capped[0], "启动行 111");
        drop(file);
        fs::remove_file(path).unwrap();
    }

    #[test]
    fn occupied_and_reserved_ports_are_skipped() {
        let foreign = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let requested = foreign.local_addr().unwrap().port();
        let port = available_port(requested, &[18188]).unwrap();
        assert_ne!(port, requested);
        assert_ne!(port, 18188);
        assert!(available_port(0, &[]).is_err());
    }

    #[test]
    fn external_http_probe_does_not_claim_process_ownership() {
        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        listener.set_nonblocking(true).unwrap();
        let port = listener.local_addr().unwrap().port();
        let server = std::thread::spawn(move || {
            let deadline = Instant::now() + Duration::from_secs(3);
            let mut socket = loop {
                match listener.accept() {
                    Ok((socket, _)) => break socket,
                    Err(e) if e.kind() == std::io::ErrorKind::WouldBlock && Instant::now() < deadline => {
                        std::thread::sleep(Duration::from_millis(5));
                    }
                    Err(e) => panic!("本地测试服务未收到连接：{e}"),
                }
            };
            socket.set_nonblocking(false).unwrap();
            socket.set_read_timeout(Some(Duration::from_secs(2))).unwrap();
            {
                use std::io::BufRead;
                let mut headers = std::io::BufReader::new(&socket).lines();
                assert!(headers.next().unwrap().unwrap().starts_with("GET /system_stats "));
                for line in headers {
                    if line.unwrap().is_empty() { break; }
                }
            }
            let body = r#"{"system":{"os":"nt"},"devices":[]}"#;
            write!(socket, "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len()).unwrap();
        });
        let status = tauri::async_runtime::block_on(comfy_bg_status(Some(format!("http://127.0.0.1:{port}"))));
        server.join().unwrap();
        assert!(status.online && !status.managed);
        assert_eq!(status.port, Some(port));
        assert!(status.pid.is_none() && status.log_path.is_none());
    }
    #[test]
    fn direct_start_reaches_service_when_requested() {
        use std::io::Write;
        let Ok(directory)=std::env::var("MOMO_COMFY_START_CHECK") else{return;};
        let root=Path::new(&directory);
        let addr="127.0.0.1:8910".parse().unwrap();
        assert!(std::net::TcpStream::connect_timeout(&addr,std::time::Duration::from_millis(200)).is_err(),"验收端口已占用，不启动另一个实例");
        let log=std::env::temp_dir().join("momo-comfy-direct-check.log");
        let (id,log)=start_direct(root,8910,&log).unwrap();
        let started=std::time::Instant::now();
        let mut ready=false;
        while started.elapsed().as_secs()<180 {
            if let Ok(mut stream)=std::net::TcpStream::connect_timeout(&addr,std::time::Duration::from_millis(500)){
                let _=stream.set_read_timeout(Some(std::time::Duration::from_secs(3)));
                let _=stream.write_all(b"GET /system_stats HTTP/1.0\r\nHost: localhost\r\n\r\n");
                let mut text=String::new();let _=stream.read_to_string(&mut text);
                if text.contains("200 OK")&&text.contains("system"){ready=true;break;}
            }
            let mut state=background().lock().unwrap();
            if state.children.iter_mut().map(|(_,c)| c).find(|c|c.id()==id).unwrap().try_wait().unwrap().is_some(){break;}
            drop(state);
            std::thread::sleep(std::time::Duration::from_secs(2));
        }
        // 只结束本测试创建的实例，正常桌面服务不受影响。
        if let Some(child)=background().lock().unwrap().children.iter_mut().map(|(_,c)| c).find(|c|c.id()==id){let _=child.kill();let _=child.wait();}
        println!("直启验收：ready={ready}，耗时={} 秒，日志={}",started.elapsed().as_secs(),log.display());
        assert!(ready,"完整 ComfyUI 未就绪，请检查验收日志");
    }
    #[test]
    fn discovery_handles_bundle_parent_ports_and_excludes_maintenance() {
        let root = std::env::temp_dir().join(format!("momo-comfy-discovery-{}", std::process::id()));
        fs::create_dir_all(root.join("ComfyUI/models")).unwrap();
        let files = [
            ("ComfyUI/main.py", ""), ("绘世启动器.exe", ""),
            ("启动 H3.cmd", "@echo off\npython ComfyUI/main.py --port 8909"),
            ("run_cpu.bat", "python ComfyUI/main.py --cpu"),
            ("update.cmd", "python ComfyUI/main.py"), ("python.exe", ""),
            ("ComfyUI/models/comfyui.exe", ""), ("说明.cmd", "rem python main.py\necho python main.py"),
        ];
        for (name, text) in files { fs::write(root.join(name), text).unwrap(); }
        let result = discover(&root).unwrap();
        assert_eq!(result.len(), 3);
        assert!(result.iter().all(|r| !r.path.starts_with(r"\\?\")));
        assert_eq!(result.iter().find(|r| r.name == "启动 H3.cmd").unwrap().port, Some(8909));
        assert_eq!(discover(&root.join("ComfyUI")).unwrap().len(), 3);
        assert!(discover(&root.join("missing")).is_err());
        for (name, _) in files { fs::remove_file(root.join(name)).unwrap(); }
        fs::remove_dir(root.join("ComfyUI/models")).unwrap();
        fs::remove_dir(root.join("ComfyUI")).unwrap();
        assert!(discover(&root).unwrap().is_empty());
        let portable = root.join("ComfyUI_windows_portable");
        fs::create_dir(&portable).unwrap();
        let encoded = [0xff, 0xfe].into_iter().chain("python ComfyUI/main.py --port=8199".encode_utf16().flat_map(u16::to_le_bytes)).collect::<Vec<_>>();
        fs::write(portable.join("启动.cmd"), encoded).unwrap();
        let single = discover(&root).unwrap();
        assert_eq!(single.len(), 1);
        assert_eq!(single[0].port, Some(8199));
        fs::remove_file(portable.join("启动.cmd")).unwrap();
        fs::remove_dir(portable).unwrap();
        fs::remove_dir(root).unwrap();
    }

    #[test]
    fn inspect_directory_from_environment_without_launching() {
        if let Ok(root) = std::env::var("MOMO_COMFY_DISCOVERY_DIR") {
            let result = discover(Path::new(&root)).unwrap();
            println!("{}", serde_json::to_string_pretty(&result).unwrap());
            assert!(!result.is_empty());
        }
    }
}
