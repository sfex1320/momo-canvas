#[cfg(windows)]
mod job;
mod proxy;
mod upload;
pub use proxy::proxy;

use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    collections::VecDeque,
    io::Read,
    net::TcpListener,
    path::{Component, Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::{Arc, Mutex, OnceLock},
    time::Duration,
};

#[derive(Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
struct Settings {
    comfy_root: Option<PathBuf>,
    comfy_port: Option<u16>,
    comfy_allowed_nodes: Vec<String>,
}

fn settings() -> Result<Settings, String> {
    let root = std::env::var_os("APPDATA").ok_or("缺少用户配置目录")?;
    match std::fs::read(PathBuf::from(root).join("momo-local-bridge/config.json")) {
        Ok(data) => serde_json::from_slice(&data).map_err(|_| "本地配置格式无效".into()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Settings::default()),
        Err(_) => Err("无法读取本地配置".into()),
    }
}

fn configured_port(settings: &Settings) -> Result<u16, String> {
    match settings.comfy_port.unwrap_or(8188) {
        0 | 14310 => Err("ComfyUI 端口无效".into()),
        port => Ok(port),
    }
}

#[derive(Default)]
struct Manager {
    child: Option<Child>,
    #[cfg(windows)]
    job: Option<std::os::windows::io::OwnedHandle>,
    port: Option<u16>,
    logs: Arc<Mutex<VecDeque<u8>>>,
}

impl Manager {
    fn refresh(&mut self) -> Result<(), String> {
        if let Some(child) = self.child.as_mut() {
            if child
                .try_wait()
                .map_err(|_| "无法读取自有进程状态")?
                .is_some()
            {
                self.child.take();
                self.port.take();
                #[cfg(windows)]
                self.job.take();
            }
        }
        Ok(())
    }
}

fn manager() -> &'static tokio::sync::Mutex<Manager> {
    static INSTANCE: OnceLock<tokio::sync::Mutex<Manager>> = OnceLock::new();
    INSTANCE.get_or_init(Default::default)
}

fn log_reader(mut reader: impl Read + Send + 'static, log: Arc<Mutex<VecDeque<u8>>>) {
    std::thread::spawn(move || {
        let mut buf = [0; 4096];
        while let Ok(len) = reader.read(&mut buf) {
            if len == 0 {
                break;
            }
            let Ok(mut tail) = log.lock() else {
                break;
            };
            let discard = (tail.len() + len).saturating_sub(64 * 1024);
            tail.drain(..discard);
            tail.extend(&buf[..len]);
        }
    });
}

fn checked_root(path: &Path) -> Result<PathBuf, String> {
    if !path.is_absolute()
        || path.file_name().is_none()
        || path.components().any(|v| v == Component::ParentDir)
    {
        return Err("请选择完整的本地 ComfyUI 安装目录".into());
    }
    #[cfg(windows)]
    if !matches!(path.components().next(),Some(Component::Prefix(p)) if matches!(p.kind(),std::path::Prefix::Disk(_)))
    {
        return Err("ComfyUI 安装目录必须位于本地盘符".into());
    }
    let resolved = path.canonicalize().map_err(|_| "ComfyUI 安装目录不可用")?;
    #[cfg(windows)]
    if !matches!(resolved.components().next(),Some(Component::Prefix(p)) if matches!(p.kind(),std::path::Prefix::VerbatimDisk(_) | std::path::Prefix::Disk(_)))
    {
        return Err("安装目录指向网络或设备路径".into());
    }
    Ok(resolved)
}

fn find_file(root: &Path, names: &[&str]) -> Option<PathBuf> {
    names
        .iter()
        .filter_map(|name| root.join(name).canonicalize().ok())
        .find(|p| p.starts_with(root) && p.is_file())
}

fn bind_directory(config: &Path, dir: &Path) -> Result<Value, String> {
    let canonical = checked_root(dir)?;
    find_file(&canonical, &["main.py", "ComfyUI/main.py"])
        .ok_or("所选目录缺少 main.py 或 ComfyUI/main.py")?;
    let mut data = match std::fs::read(config) {
        Ok(bytes) => serde_json::from_slice::<Value>(&bytes).map_err(|_| "本机配置格式无效")?,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => json!({}),
        Err(_) => return Err("无法读取本机配置".into()),
    };
    let object = data.as_object_mut().ok_or("本机配置格式无效")?;
    object.insert("comfyRoot".into(), json!(dir));
    let mut tmp = tempfile::NamedTempFile::new_in(config.parent().ok_or("配置目录无效")?)
        .map_err(|_| "无法暂存本机配置")?;
    serde_json::to_writer_pretty(&mut tmp, &data).map_err(|_| "无法写入本机配置")?;
    tmp.as_file().sync_all().map_err(|_| "无法保存本机配置")?;
    tmp.persist(config).map_err(|_| "无法替换本机配置")?;
    Ok(json!({"dir":dir}))
}

fn pick_port(preferred: u16) -> Result<u16, String> {
    TcpListener::bind(("127.0.0.1", preferred))
        .or_else(|_| TcpListener::bind(("127.0.0.1", 0)))
        .and_then(|socket| socket.local_addr())
        .map(|addr| addr.port())
        .map_err(|_| "无法分配本机端口".into())
}

fn launch(manager: &mut Manager, root: &Path, preferred: u16) -> Result<(), String> {
    let managed_portable =
        crate::runtime::home().is_ok_and(|p| root == p.join("runtimes/comfy-portable"));
    let python = bound_python(root).ok_or("未找到安装目录内的 Python")?;
    let root = checked_root(root)?;
    let main = find_file(&root, &["ComfyUI/main.py", "main.py"]).ok_or("未找到 ComfyUI/main.py")?;
    let port = pick_port(preferred)?;
    let mut command = Command::new(python);
    command
        .current_dir(main.parent().ok_or("入口目录无效")?)
        .arg("-u")
        .arg(main)
        .args(["--disable-auto-launch", "--listen", "127.0.0.1", "--port"])
        .arg(port.to_string())
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    if managed_portable {
        command.arg("--windows-standalone-build");
        if crate::runtime::gpu_vendor() == "other" {
            command.arg("--cpu");
        }
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        use windows_sys::Win32::System::Threading::{CREATE_NO_WINDOW, CREATE_SUSPENDED};
        command.creation_flags(CREATE_NO_WINDOW | CREATE_SUSPENDED);
    }
    let mut child = command.spawn().map_err(|_| "ComfyUI 后台启动失败")?;
    #[cfg(windows)]
    {
        match job::attach(&child) {
            Ok(job) => manager.job = Some(job),
            Err(_) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err("无法托管自有进程树，已终止启动".into());
            }
        }
    }
    manager.logs = Default::default();
    if let Some(out) = child.stdout.take() {
        log_reader(out, manager.logs.clone());
    }
    if let Some(err) = child.stderr.take() {
        log_reader(err, manager.logs.clone());
    }
    manager.child = Some(child);
    manager.port = Some(port);
    Ok(())
}

pub(crate) fn bound_python(root: &Path) -> Option<PathBuf> {
    let root = checked_root(root).ok()?;
    find_file(
        &root,
        &[
            "python_embeded/python.exe",
            "python/python.exe",
            ".venv/Scripts/python.exe",
            "venv/Scripts/python.exe",
            "python.exe",
        ],
    )
}

async fn running(port: u16) -> bool {
    let Ok(client) = proxy::client() else {
        return false;
    };
    let Ok(mut r) = client
        .get(format!("http://127.0.0.1:{port}/system_stats"))
        .timeout(Duration::from_secs(2))
        .send()
        .await
    else {
        return false;
    };
    if !r.status().is_success() {
        return false;
    }
    let mut data = Vec::new();
    while let Ok(Some(bytes)) = r.chunk().await {
        if data.len() + bytes.len() > 262144 {
            return false;
        }
        data.extend(bytes);
    }
    serde_json::from_slice::<Value>(&data)
        .is_ok_and(|v| v["system"].is_object() && v["devices"].is_array())
}

pub async fn rpc(command: &str, params: Value) -> Result<Value, String> {
    let mut state = manager().lock().await;
    if command == "comfy_set_dir" {
        let dir = params["dir"].as_str().ok_or("请指定 ComfyUI 目录")?;
        return bind_directory(&crate::runtime::home()?.join("config.json"), Path::new(dir));
    }
    let mut config = settings()?;
    if config.comfy_root.is_none() && matches!(command, "comfy_launch_direct" | "comfy_bg_start") {
        config.comfy_root = tokio::task::spawn_blocking(crate::runtime::discover_comfy)
            .await
            .map_err(|_| "无法检测本机 ComfyUI")?;
    }
    let command = if command == "comfy_bg_start" {
        "comfy_launch_direct"
    } else {
        command
    };
    run_command(&mut state, &config, command, params).await
}

async fn run_command(
    state: &mut Manager,
    config: &Settings,
    command: &str,
    params: Value,
) -> Result<Value, String> {
    state.refresh()?;
    let preferred = configured_port(config)?;
    if command == "comfy_bg_logs" {
        let logs = state.logs.lock().map_err(|_| "日志不可用")?;
        let bytes: Vec<_> = logs.iter().copied().collect();
        let lines = params
            .get("lines")
            .or_else(|| params.get("maxLines"))
            .and_then(Value::as_u64)
            .unwrap_or(200)
            .clamp(1, 1000) as usize;
        let text = String::from_utf8_lossy(&bytes);
        let start = text.lines().count().saturating_sub(lines);
        return Ok(json!({"lines":text.lines().skip(start).collect::<Vec<_>>()}));
    }
    if command == "comfy_bg_stop" {
        if let Some(child) = state.child.as_mut() {
            child.kill().map_err(|_| "停止自有进程失败")?;
            #[cfg(windows)]
            state.job.take();
            if let Some(child) = state.child.as_mut() {
                child.wait().map_err(|_| "无法确认自有进程退出")?;
            }
            state.child.take();
            state.port.take();
        }
    } else if !matches!(command, "comfy_bg_status" | "comfy_launch_direct") {
        return Err("不支持此后台引擎指令".into());
    }
    let mut port = state.port.unwrap_or(preferred);
    let online = running(port).await;
    if command == "comfy_launch_direct" && state.child.is_none() && !online {
        let root = config
            .comfy_root
            .as_deref()
            .ok_or("请先在本机配置 comfyRoot 指定可信安装目录")?;
        if params
            .get("directory")
            .and_then(Value::as_str)
            .is_some_and(|provided| Path::new(provided) != root)
            || params
                .get("port")
                .and_then(Value::as_u64)
                .is_some_and(|requested| requested != u64::from(preferred))
        {
            return Err("网页指定的目录或端口与本机授权不一致".into());
        }
        launch(state, root, preferred)?;
        port = state.port.unwrap_or(preferred);
    }
    Ok(
        json!({"owned":state.child.is_some(),"managed":state.child.is_some(),"running":online,"online":online,"port":port,"pid":state.child.as_ref().map(Child::id),
        "status":if online {"running"} else if state.child.is_some() {"starting"} else {"stopped"}}),
    )
}

pub async fn active_port() -> Option<u16> {
    let mut state = manager().lock().await;
    state.refresh().ok()?;
    state.port
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    #[test]
    fn bind_existing_directory_preserves_other_settings() {
        let base = tempfile::tempdir().unwrap();
        let config = base.path().join("config.json");
        let dir = base.path().join("portable");
        std::fs::create_dir_all(dir.join("ComfyUI")).unwrap();
        std::fs::write(&config, br#"{"comfyPort":8123}"#).unwrap();
        assert!(bind_directory(&config, &dir).is_err());
        std::fs::write(dir.join("ComfyUI/main.py"), "pass").unwrap();
        bind_directory(&config, &dir).unwrap();
        let value: Settings = serde_json::from_slice(&std::fs::read(config).unwrap()).unwrap();
        assert_eq!(value.comfy_root, Some(dir));
        assert_eq!(value.comfy_port, Some(8123));
    }

    #[tokio::test]
    async fn external_comfy_survives_stop_and_port_collision() {
        let listener = tokio::net::TcpListener::bind(("127.0.0.1", 0))
            .await
            .unwrap();
        let port = listener.local_addr().unwrap().port();
        assert_ne!(pick_port(port).unwrap(), port);
        let server = tokio::spawn(async move {
            for _ in 0..3 {
                let (mut socket, _) = listener.accept().await.unwrap();
                let mut request = Vec::new();
                while !request.ends_with(b"\r\n\r\n") {
                    request.push(socket.read_u8().await.unwrap());
                }
                assert!(request.starts_with(b"GET /system_stats "));
                let body = r#"{"system":{},"devices":[]}"#;
                socket
                    .write_all(
                        format!(
                            "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                            body.len(),
                            body
                        )
                        .as_bytes(),
                    )
                    .await
                    .unwrap();
            }
        });
        let config = Settings {
            comfy_port: Some(port),
            ..Default::default()
        };
        let mut manager = Manager::default();
        for command in ["comfy_launch_direct", "comfy_bg_stop", "comfy_bg_status"] {
            let status = run_command(&mut manager, &config, command, json!({}))
                .await
                .unwrap();
            assert_eq!(status["owned"], false);
            assert_eq!(status["running"], true);
        }
        server.await.unwrap();
    }
}
