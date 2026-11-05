//! MOMO 自有 mihomo 子进程：仅本机 HTTP、随机认证，绝不修改系统代理或 TUN。
use crate::owned_process_cleanup::{self as owned, Registry, CLEANUP_LIMIT};
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::{HashMap, HashSet},
    fs::{self, File, OpenOptions},
    io::{BufRead, BufReader, Read, Write},
    net::{IpAddr, TcpListener, TcpStream, ToSocketAddrs},
    path::PathBuf,
    process::{Child, Command, Stdio},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, LazyLock, Mutex,
    },
    time::{Duration, Instant},
};
use tauri::Manager;

#[derive(Clone, Deserialize)]
pub struct CoreNodeInput {
    pub id: String,
    pub name: String,
    pub proxy: Value,
}
#[derive(Clone, Serialize)]
pub struct CoreStarted {
    pub port: u16,
    pub username: String,
    pub password: String,
}
#[derive(Serialize)]
pub struct CoreStatus {
    pub running: bool,
    pub port: Option<u16>,
    pub pid: Option<u32>,
    pub binary_found: bool,
    pub last_error: Option<String>,
}
#[derive(Serialize)]
pub struct ProxyEnv {
    pub fake_ip: bool,
    pub system_proxy: crate::sysproxy::SystemProxy,
    pub proxy_apps: Vec<String>,
}
struct Running {
    child: Arc<Mutex<Child>>,
    signature: Vec<u8>,
    started: CoreStarted,
}
#[derive(Default)]
struct State {
    running: Option<Running>,
    last_error: Option<String>,
}
static STATE: LazyLock<Mutex<State>> = LazyLock::new(|| Mutex::new(State::default()));
static CHILDREN: LazyLock<Registry> = LazyLock::new(|| Mutex::new(HashMap::new()));
static CLOSING: AtomicBool = AtomicBool::new(false);
static RUN_DIR: Mutex<Option<PathBuf>> = Mutex::new(None);
const CHILD_ID: &str = "momo-proxy-core";

fn nonempty(v: Option<&Value>) -> bool {
    v.and_then(Value::as_str)
        .is_some_and(|s| !s.trim().is_empty())
}

fn normalize_proxy(input: &Value) -> Result<Value, String> {
    let raw = input.as_object().ok_or("节点必须是 JSON 对象")?;
    let mut raw: Map<String, Value> = raw
        .iter()
        .map(|(k, v)| (k.replace('_', "-"), v.clone()))
        .collect();
    let kind = raw
        .get("type")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    if kind != "hysteria2" && kind != "vless" {
        return Err("只支持 Hysteria2 或 VLESS 节点".into());
    }
    if !nonempty(raw.get("server"))
        || raw["server"]
            .as_str()
            .unwrap_or("")
            .chars()
            .any(|c| c.is_whitespace() || "/@?#".contains(c))
    {
        return Err("节点缺少有效的服务器地址".into());
    }
    if !raw
        .get("port")
        .and_then(Value::as_u64)
        .is_some_and(|p| (1..=65535).contains(&p))
    {
        return Err("节点端口须为 1–65535 的整数".into());
    }
    if !nonempty(raw.get(if kind == "vless" { "uuid" } else { "password" })) {
        return Err("节点缺少连接凭据".into());
    }
    for field in ["skip-cert-verify", "tls"] {
        if raw.get(field).is_some_and(|v| !v.is_boolean()) {
            return Err("证书与 TLS 开关必须是布尔值".into());
        }
    }
    if raw.get("skip-cert-verify").and_then(Value::as_bool) == Some(true)
        && !nonempty(raw.get("fingerprint"))
    {
        return Err("关闭证书校验时必须提供证书指纹 fingerprint".into());
    }
    if let Some(reality) = raw.get("reality-opts").and_then(Value::as_object) {
        let opts: Map<String, Value> = reality
            .iter()
            .map(|(k, v)| (k.replace('_', "-"), v.clone()))
            .filter(|(k, _)| k == "public-key" || k == "short-id")
            .collect();
        raw.insert("reality-opts".into(), Value::Object(opts));
    }
    let reality = nonempty(raw.get("reality-opts").and_then(|v| v.get("public-key")));
    if kind == "vless" && raw.get("tls").and_then(Value::as_bool) != Some(true) && !reality {
        return Err("VLESS 必须启用 TLS 或提供 Reality public-key".into());
    }
    let fields: &[&str] = if kind == "hysteria2" {
        &[
            "type",
            "name",
            "server",
            "port",
            "password",
            "up",
            "down",
            "sni",
            "alpn",
            "skip-cert-verify",
            "fingerprint",
            "obfs",
            "obfs-password",
            "ports",
            "udp",
        ]
    } else {
        &[
            "type",
            "name",
            "server",
            "port",
            "uuid",
            "flow",
            "tls",
            "servername",
            "client-fingerprint",
            "reality-opts",
            "network",
            "udp",
        ]
    };
    let mut result = Map::new();
    for key in fields {
        if let Some(v) = raw.get(*key) {
            result.insert((*key).into(), v.clone());
        }
    }
    if kind == "vless" && reality {
        result.insert("tls".into(), json!(true));
    }
    Ok(Value::Object(result))
}

fn make_config(
    nodes: &[CoreNodeInput],
    primary: Option<&str>,
    port: u16,
    password: &str,
) -> Result<Value, String> {
    if nodes.is_empty() {
        return Err("内置代理还没有服务器节点，请在 设置 → 网络 导入".into());
    }
    let mut ids = HashSet::new();
    let mut proxies = Vec::new();
    let mut names = Vec::new();
    let mut ordered: Vec<_> = nodes.iter().collect();
    ordered.sort_by_key(|n| if Some(n.id.as_str()) == primary { 0 } else { 1 });
    for (index, node) in ordered.iter().enumerate() {
        if node.id.is_empty() || !ids.insert(&node.id) {
            return Err("节点 ID 为空或重复，请重新导入".into());
        }
        let mut p = normalize_proxy(&node.proxy)?;
        // 内部名称固定，防止重名、规则名注入和凭据经名称进入日志。
        let name = format!("MOMO-{}", index + 1);
        p["name"] = json!(name);
        names.push(name);
        proxies.push(p);
    }
    Ok(json!({
        "port":port,"bind-address":"127.0.0.1","allow-lan":false,"authentication":[format!("momo:{password}")],
        "mode":"rule","rules":["MATCH,MOMO"],"proxies":proxies,
        "proxy-groups":[{"name":"MOMO","type":if nodes.len()>1 {"fallback"} else {"select"},"proxies":names,"url":"https://www.gstatic.com/generate_204","interval":300}],
        "dns":{"enable":false},"ipv6":false,"log-level":"warning","geo-auto-update":false,
        "tun":{"enable":false},"profile":{"store-selected":false,"store-fake-ip":false}
    }))
}

fn random_password() -> Result<String, String> {
    let mut bytes = [0u8; 24];
    #[cfg(windows)]
    {
        use windows::Win32::Security::Cryptography::{
            BCryptGenRandom, BCRYPT_USE_SYSTEM_PREFERRED_RNG,
        };
        unsafe { BCryptGenRandom(None, &mut bytes, BCRYPT_USE_SYSTEM_PREFERRED_RNG) }
            .ok()
            .map_err(|_| "无法生成内置代理随机口令")?;
    }
    #[cfg(not(windows))]
    {
        File::open("/dev/urandom")
            .and_then(|mut f| f.read_exact(&mut bytes))
            .map_err(|_| "无法生成内置代理随机口令")?;
    }
    const ALPHABET: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    Ok(bytes
        .iter()
        .map(|b| ALPHABET[(b & 63) as usize] as char)
        .collect())
}

fn secret_values(nodes: &[CoreNodeInput], password: &str) -> Vec<String> {
    let mut secrets = vec![password.to_string()];
    for n in nodes {
        for k in ["password", "uuid", "obfs-password", "obfs_password"] {
            if let Some(s) = n.proxy.get(k).and_then(Value::as_str) {
                if !s.is_empty() {
                    secrets.push(s.into());
                }
            }
        }
    }
    secrets.sort_by_key(|s| std::cmp::Reverse(s.len()));
    secrets
}
fn redact(text: &str, secrets: &[String]) -> String {
    let mut result = text.to_string();
    for secret in secrets {
        if secret.is_empty() {
            continue;
        }
        result = result.replace(secret, "<已隐藏>");
        if let Ok(encoded) = serde_json::to_string(secret) {
            result = result.replace(&encoded[1..encoded.len() - 1], "<已隐藏>");
        }
        let encoded: String = secret
            .bytes()
            .map(|b| {
                if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) {
                    (b as char).to_string()
                } else {
                    format!("%{b:02X}")
                }
            })
            .collect();
        result = result.replace(&encoded, "<已隐藏>");
    }
    result
}
fn pipe_log(reader: impl Read + Send + 'static, file: Arc<Mutex<File>>, secrets: Vec<String>) {
    std::thread::spawn(move || {
        // 限制单行读取，外部内核的异常输出不能无限分配内存。
        let mut reader = BufReader::new(reader);
        loop {
            let mut bytes = Vec::new();
            match reader.by_ref().take(16_385).read_until(b'\n', &mut bytes) {
                Ok(0) | Err(_) => break,
                _ => {}
            }
            if bytes.len() > 16_384 {
                // 超长行整行丢弃，不能把横跨分块边界的凭据片段写进日志。
                while bytes.last() != Some(&b'\n') {
                    bytes.clear();
                    match reader.by_ref().take(16_385).read_until(b'\n', &mut bytes) {
                        Ok(0) | Err(_) => return,
                        _ => {}
                    }
                }
                continue;
            }
            let line = redact(&String::from_utf8_lossy(&bytes), &secrets);
            if let Ok(mut f) = file.lock() {
                let _ = f.write_all(line.as_bytes());
            }
        }
    });
}
fn binary_path(app: &tauri::AppHandle) -> Option<PathBuf> {
    if let Ok(dir) = app.path().resource_dir() {
        let installed = dir.join("proxy-core/mihomo.exe");
        if installed.is_file() {
            return Some(installed);
        }
    }
    #[cfg(debug_assertions)]
    {
        let dev = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("resources/proxy-core/mihomo.exe");
        if dev.is_file() {
            return Some(dev);
        }
    }
    None
}
fn delete_config() -> Result<(), String> {
    let dir = RUN_DIR.lock().map_err(|_| "内置代理目录状态不可用")?;
    if let Some(dir) = dir.as_ref() {
        match fs::remove_file(dir.join("config.yaml")) {
            Ok(()) => {}
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(_) => return Err("内置代理凭据配置删除失败，请检查应用数据目录权限".into()),
        }
    }
    Ok(())
}
fn stop_locked(state: &mut State) -> Result<(), String> {
    // spawn 登记后也可能因退出竞速返回错误，此时 STATE 尚无 child，仍必须保留并回收登记表。
    if !owned::stop_registered(&CHILDREN, CLEANUP_LIMIT).complete() {
        return Err("内置代理停止尚未确认，请稍后重试".into());
    }
    state.running = None;
    if let Ok(mut children) = CHILDREN.lock() {
        children.remove(CHILD_ID);
    }
    delete_config()
}
fn alive(running: &Running) -> bool {
    running
        .child
        .lock()
        .is_ok_and(|mut c| matches!(c.try_wait(), Ok(None)))
}

fn start(
    app: tauri::AppHandle,
    nodes: Vec<CoreNodeInput>,
    primary: Option<String>,
) -> Result<CoreStarted, String> {
    let mut state = STATE.lock().map_err(|_| "内置代理状态不可用")?;
    if CLOSING.load(Ordering::Acquire) {
        return Err("应用正在退出，未启动内置代理".into());
    }
    let signature = Sha256::digest(
        serde_json::to_vec(&(
            nodes
                .iter()
                .map(|n| (&n.id, &n.name, &n.proxy))
                .collect::<Vec<_>>(),
            &primary,
        ))
        .map_err(|_| "节点配置无效")?,
    )
    .to_vec();
    if let Some(r) = &state.running {
        if r.signature == signature && alive(r) {
            return Ok(r.started.clone());
        }
    }
    stop_locked(&mut state)?;
    let result = (|| {
        let binary = binary_path(&app).ok_or("未找到内置代理内核，请重新安装 MOMO")?;
        let password = random_password()?;
        let listener = TcpListener::bind("127.0.0.1:0").map_err(|_| "无法分配内置代理本机端口")?;
        let port = listener
            .local_addr()
            .map_err(|_| "无法读取本机端口")?
            .port();
        let config = make_config(&nodes, primary.as_deref(), port, &password)?;
        let run = app
            .path()
            .app_data_dir()
            .map_err(|_| "无法定位应用数据目录")?
            .join("proxy-core/run");
        fs::create_dir_all(&run).map_err(|_| "无法创建内置代理运行目录")?;
        *RUN_DIR.lock().map_err(|_| "内置代理目录状态不可用")? = Some(run.clone());
        let path = run.join("config.yaml");
        fs::write(
            &path,
            serde_json::to_vec(&config).map_err(|_| "无法生成代理配置")?,
        )
        .map_err(|_| "无法写入内置代理配置")?;
        let logfile = Arc::new(Mutex::new(
            OpenOptions::new()
                .create(true)
                .write(true)
                .truncate(true)
                .open(run.join("core.log"))
                .map_err(|_| "无法写入内置代理日志")?,
        ));
        let secrets = secret_values(&nodes, &password);
        let mut command = Command::new(binary);
        command
            .arg("-d")
            .arg(&run)
            .arg("-f")
            .arg(&path)
            .current_dir(&run)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(0x08000000);
        }
        drop(listener);
        let child =
            owned::spawn_registered(&CHILDREN, &CLOSING, CHILD_ID.into(), || command.spawn())?;
        {
            let mut process = child.lock().map_err(|_| "内置代理进程状态不可用")?;
            if let Some(out) = process.stdout.take() {
                pipe_log(out, logfile.clone(), secrets.clone());
            }
            if let Some(err) = process.stderr.take() {
                pipe_log(err, logfile, secrets.clone());
            }
        }
        let started = CoreStarted {
            port,
            username: "momo".into(),
            password,
        };
        state.running = Some(Running {
            child,
            signature,
            started: started.clone(),
        });
        let deadline = Instant::now() + Duration::from_secs(8);
        while Instant::now() < deadline && !CLOSING.load(Ordering::Acquire) {
            if !alive(state.running.as_ref().unwrap()) {
                break;
            }
            if TcpStream::connect_timeout(
                &([127, 0, 0, 1], port).into(),
                Duration::from_millis(100),
            )
            .is_ok()
                && alive(state.running.as_ref().unwrap())
            {
                return Ok(started);
            }
            std::thread::sleep(Duration::from_millis(80));
        }
        let mut bytes = Vec::new();
        if let Ok(mut file) = File::open(run.join("core.log")) {
            use std::io::{Seek, SeekFrom};
            let _ = file
                .seek(SeekFrom::End(-16_384))
                .or_else(|_| file.seek(SeekFrom::Start(0)));
            let _ = file.take(16_384).read_to_end(&mut bytes);
        }
        let tail = redact(&String::from_utf8_lossy(&bytes), &secrets)
            .lines()
            .rev()
            .take(8)
            .collect::<Vec<_>>()
            .into_iter()
            .rev()
            .collect::<Vec<_>>()
            .join("\n");
        Err(format!(
            "内置代理启动失败或等待超过 8 秒{}",
            if tail.is_empty() {
                String::new()
            } else {
                format!("：\n{tail}")
            }
        ))
    })();
    if let Err(ref error) = result {
        let cleanup = stop_locked(&mut state);
        let _ = delete_config();
        state.last_error = Some(error.clone());
        if let Err(cleanup) = cleanup {
            return Err(format!("{error}；{cleanup}"));
        }
    } else {
        state.last_error = None;
    }
    result
}

#[tauri::command]
pub async fn proxy_core_start(
    app: tauri::AppHandle,
    nodes: Vec<CoreNodeInput>,
    primary_id: Option<String>,
) -> Result<CoreStarted, String> {
    tauri::async_runtime::spawn_blocking(move || start(app, nodes, primary_id))
        .await
        .map_err(|_| "内置代理启动任务失败".to_string())?
}
#[tauri::command]
pub async fn proxy_core_stop() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(|| {
        let mut state = STATE.lock().map_err(|_| "内置代理状态不可用")?;
        stop_locked(&mut state)
    })
    .await
    .map_err(|_| "内置代理停止任务失败".to_string())?
}
#[tauri::command]
pub async fn proxy_core_status(app: tauri::AppHandle) -> Result<CoreStatus, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut state = STATE.lock().map_err(|_| "内置代理状态不可用".to_string())?;
        if state.running.as_ref().is_some_and(|r| !alive(r)) {
            stop_locked(&mut state)?;
            state.last_error = Some("内置代理进程已退出，请重试或检查节点".into());
        }
        Ok(CoreStatus {
            running: state.running.is_some(),
            port: state.running.as_ref().map(|r| r.started.port),
            pid: state
                .running
                .as_ref()
                .and_then(|r| r.child.lock().ok().map(|c| c.id())),
            binary_found: binary_path(&app).is_some(),
            last_error: state.last_error.clone(),
        })
    })
    .await
    .map_err(|_| "内置代理状态任务失败".to_string())?
}
fn is_fake_ip(ip: IpAddr) -> bool {
    matches!(ip, IpAddr::V4(ip) if ip.octets()[0] == 198 && (ip.octets()[1] == 18 || ip.octets()[1] == 19))
}
fn proxy_app(name: &str) -> bool {
    let name = name.to_lowercase();
    [
        "clash", "mihomo", "verge", "sing-box", "v2ray", "xray", "nekoray", "hiddify",
    ]
    .iter()
    .any(|part| name.contains(part))
}
#[tauri::command]
pub async fn proxy_env_detect() -> Result<ProxyEnv, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let fake_ip = ["api.openai.com:443", "www.google.com:443"]
            .iter()
            .any(|host| {
                host.to_socket_addrs()
                    .is_ok_and(|mut addresses| addresses.any(|a| is_fake_ip(a.ip())))
            });
        // 只看我们登记的进程 PID，不按名称终止或排除用户启动的 mihomo。
        let own_pid = CHILDREN
            .lock()
            .ok()
            .and_then(|r| r.get(CHILD_ID).cloned())
            .and_then(|c| c.lock().ok().map(|c| c.id()));
        let sys = sysinfo::System::new_all();
        let mut proxy_apps: Vec<_> = sys
            .processes()
            .iter()
            .filter(|(pid, p)| {
                Some(pid.as_u32()) != own_pid && proxy_app(&p.name().to_string_lossy())
            })
            .map(|(_, p)| p.name().to_string_lossy().to_string())
            .collect();
        proxy_apps.sort();
        proxy_apps.dedup();
        ProxyEnv {
            fake_ip,
            system_proxy: crate::sysproxy::get_system_proxy(),
            proxy_apps,
        }
    })
    .await
    .map_err(|_| "代理环境检测失败".to_string())
}
pub fn cleanup_on_exit() {
    CLOSING.store(true, Ordering::Release);
    let _ = owned::stop_registered(&CHILDREN, CLEANUP_LIMIT);
    // 不等待正在启动的 STATE 锁；spawn 登记门负责回收退出竞速中的迟到进程。
    if delete_config().is_err() {
        crate::runtime_log::record("内置代理凭据配置清理失败，请检查应用数据目录权限");
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn node(id: &str) -> CoreNodeInput {
        CoreNodeInput {
            id: id.into(),
            name: "假节点".into(),
            proxy: json!({"name":"不可信名称","type":"hysteria2","server":"fake.example","port":443,"password":"fake-password","skip_cert_verify":true,"fingerprint":"FAKE","external-controller":"0.0.0.0:9090","dialer-proxy":"evil","tun":{"enable":true}}),
        }
    }
    #[test]
    fn config_is_local_authenticated_whitelisted_and_primary_first() {
        let a = node("a");
        let mut b = node("b");
        b.proxy["server"] = json!("backup.example");
        let c = make_config(&[a, b], Some("b"), 18888, "random-password").unwrap();
        assert_eq!(c["bind-address"], "127.0.0.1");
        assert_eq!(c["allow-lan"], false);
        assert_eq!(c["authentication"][0], "momo:random-password");
        assert_eq!(c["proxies"][0]["server"], "backup.example");
        assert_eq!(c["proxy-groups"][0]["type"], "fallback");
        assert!(c.get("external-controller").is_none());
        assert!(c.get("mixed-port").is_none());
        assert_eq!(c["tun"]["enable"], false);
        assert!(c["proxies"][0].get("dialer-proxy").is_none());
        assert!(c["proxies"][0].get("tun").is_none());
        assert_eq!(c["proxies"][0]["skip-cert-verify"], true);
        assert_eq!(
            make_config(&[node("x")], None, 1, "p").unwrap()["proxy-groups"][0]["type"],
            "select"
        );
    }
    #[test]
    fn unsafe_or_incomplete_nodes_are_rejected_without_secrets() {
        for field in ["fingerprint", "password", "server", "port"] {
            let mut n = node("x");
            n.proxy.as_object_mut().unwrap().remove(field);
            let error = normalize_proxy(&n.proxy).unwrap_err();
            assert!(!error.contains("fake-password"));
        }
        assert!(normalize_proxy(
            &json!({"type":"vless","server":"a","port":443,"uuid":"fake-uuid"})
        )
        .is_err());
        let v=normalize_proxy(&json!({"type":"vless","server":"a","port":443,"uuid":"fake-uuid","client_fingerprint":"chrome","reality_opts":{"public_key":"fake-public","short_id":"abcd","extra":"blocked"}})).unwrap();
        assert_eq!(v["reality-opts"]["public-key"], "fake-public");
        assert_eq!(v["tls"], true);
        assert_eq!(v["client-fingerprint"], "chrome");
        assert!(v["reality-opts"].get("extra").is_none());
    }
    #[test]
    fn fake_ip_and_proxy_process_detection() {
        for ip in ["198.18.0.0", "198.19.255.255"] {
            assert!(is_fake_ip(ip.parse().unwrap()));
        }
        for ip in ["198.17.255.255", "198.20.0.0", "127.0.0.1", "::1"] {
            assert!(!is_fake_ip(ip.parse().unwrap()));
        }
        for name in [
            "Clash Verge.exe",
            "mihomo.exe",
            "sing-box.exe",
            "v2ray",
            "XRAY",
            "nekoray",
            "hiddify",
        ] {
            assert!(proxy_app(name));
        }
        assert!(!proxy_app("momo.exe"));
    }
    #[test]
    fn random_authentication_and_logs_do_not_disclose_credentials() {
        let a = random_password().unwrap();
        let b = random_password().unwrap();
        assert_eq!(a.len(), 24);
        assert_ne!(a, b);
        let secrets = secret_values(&[node("x")], &a);
        let log = redact(&format!("password={a} fake-password"), &secrets);
        assert!(!log.contains(&a));
        assert!(!log.contains("fake-password"));
    }
}
