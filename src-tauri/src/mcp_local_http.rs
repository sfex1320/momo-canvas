//! 本机 MCP 的有界 HTTP/JSON-RPC 传输；不依赖桌面运行时。
use serde_json::{json, Value};
use std::{
    collections::{HashMap, HashSet, VecDeque},
    fs::{self, OpenOptions},
    io::{BufReader, Read, Write},
    net::{IpAddr, Shutdown, TcpListener, TcpStream},
    path::Path,
    sync::{
        atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering},
        mpsc, Arc, Mutex,
    },
    thread::{self, JoinHandle},
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

const MAX_BODY: usize = 1024 * 1024;
const MAX_HEADERS: usize = 16 * 1024;
const MAX_CONNECTIONS: usize = 16;
const MAX_PENDING: usize = 64;
const CALL_TIMEOUT: Duration = Duration::from_secs(15);
const HEARTBEAT_TIMEOUT: Duration = Duration::from_secs(5);
const VERSIONS: [&str; 2] = ["2025-06-18", "2025-11-25"];

pub struct Info {
    pub port: u16,
    pub token: String,
    pub tool_count: usize,
    pub worker_ready: bool,
}
#[derive(Clone)]
pub struct Call {
    pub id: String,
    pub name: String,
    pub arguments: Value,
    pub expires_at: u64,
}
struct Pending {
    call: Call,
    deadline: Instant,
    result: mpsc::Sender<Result<Value, String>>,
}

#[derive(Default)]
struct Work {
    tools: Vec<Value>,
    published: bool,
    heartbeat: Option<Instant>,
    queue: VecDeque<String>,
    pending: HashMap<String, Pending>,
    sequence: u64,
}
impl Work {
    fn ready(&self) -> bool {
        self.published
            && self
                .heartbeat
                .is_some_and(|t| t.elapsed() <= HEARTBEAT_TIMEOUT)
    }
    // 领取前再次检查有效期；超时/失联的调用永不在下一次心跳时复活。
    fn prune(&mut self) {
        let now = Instant::now();
        let offline = !self.ready();
        self.pending.retain(|_, item| {
            if item.deadline <= now || offline {
                let message = if offline {
                    "MOMO 前端执行器已离线"
                } else {
                    "等待 MOMO 前端响应超时"
                };
                let _ = item.result.send(Err(message.into()));
                false
            } else {
                true
            }
        });
        let pending = &self.pending;
        self.queue.retain(|id| pending.contains_key(id));
    }
    fn cancel_all(&mut self) {
        for (_, item) in self.pending.drain() {
            let _ = item.result.send(Err("本机 MCP 服务已停止".into()));
        }
        self.queue.clear();
        self.heartbeat = None;
    }
}
struct Shared {
    port: u16,
    token: String,
    instance: String,
    stopped: AtomicBool,
    active: AtomicUsize,
    connection_sequence: AtomicU64,
    sockets: Mutex<HashMap<u64, TcpStream>>,
    work: Mutex<Work>,
}
pub struct LocalServer {
    shared: Arc<Shared>,
    listener: Option<JoinHandle<()>>,
}
impl LocalServer {
    pub fn start(port: u16, token: String) -> Result<Self, String> {
        if !valid_token(&token) {
            return Err("本机 MCP 令牌无效".into());
        }
        let listener = TcpListener::bind(("127.0.0.1", port))
            .map_err(|e| format!("本机 MCP 端口无法监听：{e}"))?;
        listener
            .set_nonblocking(true)
            .map_err(|e| format!("本机 MCP 监听初始化失败：{e}"))?;
        let port = listener.local_addr().map_err(|e| e.to_string())?.port();
        let shared = Arc::new(Shared {
            port,
            token,
            instance: random_token()?,
            stopped: AtomicBool::new(false),
            active: AtomicUsize::new(0),
            connection_sequence: AtomicU64::new(0),
            sockets: Mutex::new(HashMap::new()),
            work: Mutex::new(Work::default()),
        });
        let worker = shared.clone();
        let handle = thread::Builder::new()
            .name("momo-local-mcp".into())
            .spawn(move || serve(listener, worker))
            .map_err(|e| format!("本机 MCP 服务线程无法启动：{e}"))?;
        Ok(Self {
            shared,
            listener: Some(handle),
        })
    }
    pub fn info(&self) -> Info {
        let mut work = self.shared.work.lock().unwrap_or_else(|e| e.into_inner());
        work.prune();
        Info {
            port: self.shared.port,
            token: self.shared.token.clone(),
            tool_count: work.tools.len(),
            worker_ready: !self.shared.stopped.load(Ordering::Acquire) && work.ready(),
        }
    }
    pub fn publish(&self, tools: Vec<Value>) -> Result<(), String> {
        if self.shared.stopped.load(Ordering::Acquire) {
            return Err("本机 MCP 服务未启动".into());
        }
        if tools.len() > 1024
            || serde_json::to_vec(&tools).map_err(|e| e.to_string())?.len() > MAX_BODY
        {
            return Err("本机 MCP 工具目录超过上限".into());
        }
        let mut names = HashSet::new();
        for tool in &tools {
            let name = tool
                .get("name")
                .and_then(Value::as_str)
                .filter(|n| !n.is_empty() && n.len() <= 128)
                .ok_or("本机 MCP 工具名称无效")?;
            if !names.insert(name.to_owned()) {
                return Err("本机 MCP 工具名称重复".into());
            }
            if !tool.get("inputSchema").is_some_and(Value::is_object) {
                return Err("本机 MCP 工具参数结构无效".into());
            }
        }
        let mut work = self.shared.work.lock().unwrap_or_else(|e| e.into_inner());
        work.prune();
        work.pending.retain(|_, item| {
            if names.contains(&item.call.name) {
                true
            } else {
                let _ = item.result.send(Err("本机 MCP 工具已移除".into()));
                false
            }
        });
        let surviving: HashSet<_> = work.pending.keys().cloned().collect();
        work.queue.retain(|id| surviving.contains(id));
        work.tools = tools;
        work.published = true;
        Ok(())
    }
    pub fn poll(&self) -> Vec<Call> {
        if self.shared.stopped.load(Ordering::Acquire) {
            return Vec::new();
        }
        let mut work = self.shared.work.lock().unwrap_or_else(|e| e.into_inner());
        work.prune();
        work.heartbeat = Some(Instant::now());
        let queue = std::mem::take(&mut work.queue);
        let now = Instant::now();
        let unix_now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis() as u64;
        queue
            .into_iter()
            .filter_map(|id| {
                work.pending.get(&id).map(|p| {
                    let mut call = p.call.clone();
                    // 前端跨 IPC 领取后也须检查有效期，避免事件循环恢复时执行旧调用。
                    let remaining = p
                        .deadline
                        .saturating_duration_since(now)
                        .min(HEARTBEAT_TIMEOUT);
                    call.expires_at = unix_now.saturating_add(remaining.as_millis() as u64);
                    call
                })
            })
            .collect()
    }
    pub fn complete(&self, id: &str, result: Value) -> bool {
        if !result.get("content").is_some_and(Value::is_array)
            || result.get("isError").is_some_and(|v| !v.is_boolean())
            || result
                .get("structuredContent")
                .is_some_and(|v| !v.is_object())
        {
            return false;
        }
        if self.shared.stopped.load(Ordering::Acquire) {
            return false;
        }
        let mut work = self.shared.work.lock().unwrap_or_else(|e| e.into_inner());
        work.prune();
        let Some(pending) = work.pending.remove(id) else {
            return false;
        };
        work.queue.retain(|queued| queued != id);
        pending.result.send(Ok(result)).is_ok()
    }
    pub fn stop(&mut self) {
        if self.shared.stopped.swap(true, Ordering::AcqRel) {
            return;
        }
        self.shared
            .work
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .cancel_all();
        for stream in self
            .shared
            .sockets
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .values()
        {
            let _ = stream.shutdown(Shutdown::Both);
        }
        if let Some(handle) = self.listener.take() {
            let _ = handle.join();
        }
    }
}
impl Drop for LocalServer {
    fn drop(&mut self) {
        self.stop();
    }
}

// BCrypt 系统首选随机源，不用时间、进程号或地址作为密钥熵。
pub fn random_token() -> Result<String, String> {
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
        if unsafe {
            BCryptGenRandom(
                std::ptr::null_mut(),
                bytes.as_mut_ptr(),
                bytes.len() as u32,
                2,
            )
        } < 0
        {
            return Err("系统随机源失败，无法生成本机 MCP 令牌".into());
        }
    }
    #[cfg(not(windows))]
    fs::File::open("/dev/urandom")
        .and_then(|mut file| file.read_exact(&mut bytes))
        .map_err(|_| "系统随机源失败，无法生成本机 MCP 令牌")?;
    Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
}
fn valid_token(token: &str) -> bool {
    token.len() == 64
        && token
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}
pub fn load_token(path: &Path) -> Result<String, String> {
    match fs::File::open(path) {
        Ok(file) => {
            let mut bytes = Vec::new();
            file.take((MAX_HEADERS + 1) as u64)
                .read_to_end(&mut bytes)
                .map_err(|e| format!("读取本机 MCP 配对文件失败：{e}"))?;
            if bytes.len() > MAX_HEADERS {
                return Err("本机 MCP 配对文件过大，请移除无效配置后重试".into());
            }
            let value: Value = serde_json::from_slice(&bytes)
                .map_err(|_| "本机 MCP 配对文件损坏，请移除无效配置后重试")?;
            let token = value
                .get("token")
                .and_then(Value::as_str)
                .filter(|t| valid_token(t))
                .ok_or("本机 MCP 配对令牌损坏，请移除无效配置后重试")?;
            Ok(token.into())
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => random_token(),
        Err(e) => Err(format!("读取本机 MCP 配对文件失败：{e}")),
    }
}
pub fn save_descriptor(path: &Path, port: u16, token: &str) -> Result<(), String> {
    let parent = path.parent().ok_or("本机 MCP 配对路径无效")?;
    fs::create_dir_all(parent).map_err(|e| format!("创建本机 MCP 配对目录失败：{e}"))?;
    let temporary = parent.join(format!(".local-mcp-{}.tmp", &random_token()?[..16]));
    let mut options = OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let result = (|| {
        let mut file = options
            .open(&temporary)
            .map_err(|e| format!("写入本机 MCP 配对文件失败：{e}"))?;
        let bytes = serde_json::to_vec_pretty(&json!({"schema":1,"port":port,"url":format!("http://127.0.0.1:{port}/mcp"),"token":token})).map_err(|e| e.to_string())?;
        file.write_all(&bytes)
            .and_then(|_| file.sync_all())
            .map_err(|e| format!("写入本机 MCP 配对文件失败：{e}"))?;
        drop(file);
        fs::rename(&temporary, path).map_err(|e| format!("保存本机 MCP 配对文件失败：{e}"))
    })();
    if result.is_err() {
        let _ = fs::remove_file(temporary);
    }
    result
}

struct ConnectionGuard {
    shared: Arc<Shared>,
    id: u64,
}
impl Drop for ConnectionGuard {
    fn drop(&mut self) {
        self.shared
            .sockets
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(&self.id);
        self.shared.active.fetch_sub(1, Ordering::AcqRel);
    }
}
fn serve(listener: TcpListener, shared: Arc<Shared>) {
    while !shared.stopped.load(Ordering::Acquire) {
        match listener.accept() {
            Ok((mut stream, peer)) => {
                if shared.stopped.load(Ordering::Acquire) || !peer.ip().is_loopback() {
                    let _ = stream.shutdown(Shutdown::Both);
                    continue;
                }
                // Windows 的 accept 可继承监听套接字的非阻塞模式；请求读取须明确恢复。
                if stream.set_nonblocking(false).is_err() {
                    continue;
                }
                if shared.active.load(Ordering::Acquire) >= MAX_CONNECTIONS {
                    let _ = stream.set_write_timeout(Some(Duration::from_millis(100)));
                    respond(
                        &mut stream,
                        503,
                        Some(json!({"error":"本机 MCP 并发连接已满"})),
                    );
                    continue;
                }
                let id = shared.connection_sequence.fetch_add(1, Ordering::Relaxed);
                let Ok(copy) = stream.try_clone() else {
                    continue;
                };
                {
                    let mut sockets = shared.sockets.lock().unwrap_or_else(|e| e.into_inner());
                    if shared.stopped.load(Ordering::Acquire) {
                        let _ = stream.shutdown(Shutdown::Both);
                        continue;
                    }
                    sockets.insert(id, copy);
                }
                shared.active.fetch_add(1, Ordering::AcqRel);
                let guard = ConnectionGuard {
                    shared: shared.clone(),
                    id,
                };
                let context = shared.clone();
                // spawn 失败时闭包销毁仍会释放 ConnectionGuard。
                let _ = thread::Builder::new()
                    .name("momo-local-mcp-http".into())
                    .spawn(move || {
                        let _guard = guard;
                        handle_http(&mut stream, context);
                    });
            }
            Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                thread::sleep(Duration::from_millis(10))
            }
            Err(_) => break,
        }
    }
}
struct Request {
    method: String,
    path: String,
    headers: HashMap<String, String>,
}
fn read_headers(stream: &mut TcpStream) -> Result<(Request, BufReader<&mut TcpStream>), u16> {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(1)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(1)));
    let mut reader = BufReader::new(stream);
    let mut bytes = Vec::with_capacity(1024);
    let deadline = Instant::now() + Duration::from_secs(5);
    loop {
        if bytes.len() >= MAX_HEADERS {
            return Err(431);
        }
        if Instant::now() >= deadline {
            return Err(408);
        }
        let mut byte = [0];
        reader.read_exact(&mut byte).map_err(|_| 408u16)?;
        bytes.push(byte[0]);
        if bytes.ends_with(b"\r\n\r\n") {
            break;
        }
    }
    let text = std::str::from_utf8(&bytes).map_err(|_| 400u16)?;
    if !text.is_ascii() {
        return Err(400);
    }
    let mut lines = text[..text.len() - 4].split("\r\n");
    let mut first = lines.next().ok_or(400u16)?.split(' ');
    let method = first.next().filter(|s| !s.is_empty()).ok_or(400u16)?;
    let path = first.next().filter(|s| !s.is_empty()).ok_or(400u16)?;
    if !matches!(first.next(), Some("HTTP/1.1") | Some("HTTP/1.0")) || first.next().is_some() {
        return Err(400);
    }
    let mut headers = HashMap::new();
    for line in lines {
        let (name, value) = line.split_once(':').ok_or(400u16)?;
        if name.is_empty()
            || !name
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"!#$%&'*+-.^_`|~".contains(&b))
            || value.bytes().any(|b| b < 32 && b != b'\t' || b == 127)
        {
            return Err(400);
        }
        if headers
            .insert(
                name.to_ascii_lowercase(),
                value.trim_matches([' ', '\t']).into(),
            )
            .is_some()
        {
            return Err(400);
        }
        if headers.len() > 100 {
            return Err(431);
        }
    }
    Ok((
        Request {
            method: method.into(),
            path: path.into(),
            headers,
        },
        reader,
    ))
}
fn constant_eq(expected: &str, actual: &str) -> bool {
    let mut difference = expected.len() ^ actual.len();
    for (index, byte) in expected.bytes().enumerate() {
        difference |=
            std::hint::black_box(byte ^ actual.as_bytes().get(index).copied().unwrap_or(0))
                as usize;
    }
    std::hint::black_box(difference) == 0
}
fn valid_origin(origin: &str) -> bool {
    let Some((scheme, authority)) = origin.split_once("://") else {
        return false;
    };
    if !scheme.eq_ignore_ascii_case("http") && !scheme.eq_ignore_ascii_case("https") {
        return false;
    }
    if authority.is_empty()
        || authority
            .bytes()
            .any(|b| b <= 32 || b >= 127 || b"/@?#\\".contains(&b))
    {
        return false;
    }
    let (host, port) = if let Some(rest) = authority.strip_prefix('[') {
        let Some((host, tail)) = rest.split_once(']') else {
            return false;
        };
        // 方括号只允许合法 IPv6 字面量，不能包域名或 IPv4。
        if !host
            .parse::<std::net::Ipv6Addr>()
            .is_ok_and(|ip| ip.is_loopback())
        {
            return false;
        }
        let port = if tail.is_empty() {
            None
        } else {
            tail.strip_prefix(':')
        };
        if !tail.is_empty() && port.is_none() {
            return false;
        }
        (host, port)
    } else if let Some((host, port)) = authority.split_once(':') {
        (host, Some(port))
    } else {
        (authority, None)
    };
    if let Some(port) = port {
        if port.is_empty()
            || !port.bytes().all(|b| b.is_ascii_digit())
            || !port.parse::<u16>().is_ok_and(|p| p > 0)
        {
            return false;
        }
    }
    host.eq_ignore_ascii_case("localhost")
        || host.parse::<IpAddr>().is_ok_and(|ip| ip.is_loopback())
}
fn validate_request(request: &Request, shared: &Shared) -> Result<usize, u16> {
    let headers = &request.headers;
    let host = headers.get("host").ok_or(403u16)?;
    if !host.eq_ignore_ascii_case(&format!("localhost:{}", shared.port))
        && host != &format!("127.0.0.1:{}", shared.port)
    {
        return Err(403);
    }
    if headers.get("origin").is_some_and(|v| !valid_origin(v)) {
        return Err(403);
    }
    let actual = headers
        .get("authorization")
        .and_then(|v| v.split_once(' '))
        .filter(|(scheme, _)| scheme.eq_ignore_ascii_case("Bearer"))
        .map(|(_, token)| token)
        .unwrap_or("");
    if !constant_eq(&shared.token, actual) {
        return Err(401);
    }
    if request.path != "/mcp" {
        return Err(404);
    }
    if request.method != "POST" {
        return Err(405);
    }
    if headers
        .get("mcp-protocol-version")
        .is_some_and(|v| !VERSIONS.contains(&v.as_str()))
    {
        return Err(400);
    }
    if headers.contains_key("transfer-encoding") {
        return Err(400);
    }
    if headers.contains_key("expect") {
        return Err(417);
    }
    let length = headers.get("content-length").ok_or(411u16)?;
    if length.is_empty() || !length.bytes().all(|b| b.is_ascii_digit()) {
        return Err(400);
    }
    let length = length.parse::<usize>().map_err(|_| 413u16)?;
    if length > MAX_BODY {
        return Err(413);
    }
    if !headers.get("content-type").is_some_and(|v| {
        v.split(';')
            .next()
            .unwrap_or("")
            .trim()
            .eq_ignore_ascii_case("application/json")
    }) {
        return Err(415);
    }
    Ok(length)
}
fn handle_http(stream: &mut TcpStream, shared: Arc<Shared>) {
    let parsed = read_headers(stream);
    // BufReader 借用必须先结束，随后才能写 HTTP 响应。
    let (status, response) = match parsed {
        Err(status) => (
            status,
            Some(json!({"error":"本机 MCP 请求头无效或读取超时"})),
        ),
        Ok((request, mut reader)) => match validate_request(&request, &shared) {
            Err(status) => (status, Some(json!({"error":"本机 MCP 请求被拒绝"}))),
            Ok(length) => {
                let mut body = vec![0; length];
                let deadline = Instant::now() + Duration::from_secs(5);
                let mut offset = 0;
                while offset < length {
                    let Some(left) = deadline.checked_duration_since(Instant::now()) else {
                        break;
                    };
                    let _ = reader.get_ref().set_read_timeout(Some(left));
                    match reader.read(&mut body[offset..]) {
                        Ok(0) | Err(_) => break,
                        Ok(n) => offset += n,
                    }
                }
                if offset != length {
                    (
                        408,
                        Some(json!({"error":"本机 MCP 请求体不完整或读取超时"})),
                    )
                } else {
                    match serde_json::from_slice::<Value>(&body) {
                        Err(_) => (400, Some(rpc_error(Value::Null, -32700, "JSON 解析失败"))),
                        Ok(value) => dispatch(value, &shared),
                    }
                }
            }
        },
    };
    respond(stream, status, response);
}
fn rpc_error(id: Value, code: i32, message: &str) -> Value {
    json!({"jsonrpc":"2.0","id":id,"error":{"code":code,"message":message}})
}
fn dispatch(value: Value, shared: &Shared) -> (u16, Option<Value>) {
    let id = value
        .get("id")
        .filter(|id| id.is_null() || id.is_string() || id.is_number())
        .cloned()
        .unwrap_or(Value::Null);
    let valid_id = value
        .get("id")
        .is_none_or(|id| id.is_null() || id.is_string() || id.is_number());
    let method = value.get("method").and_then(Value::as_str);
    if !value.is_object()
        || value.get("jsonrpc").and_then(Value::as_str) != Some("2.0")
        || !valid_id
        || method.is_none()
        || value
            .get("params")
            .is_some_and(|params| !params.is_object())
    {
        return (200, Some(rpc_error(id, -32600, "JSON-RPC 请求无效")));
    }
    // 通知不产生 RPC 回复，也不能作为绕过审阅的工具调用。
    if value.get("id").is_none() {
        return (202, None);
    }
    let params = value.get("params").cloned().unwrap_or_else(|| json!({}));
    let result: Result<Value, (i32, String)> = match method.unwrap_or("") {
        "initialize" => {
            let version = params
                .get("protocolVersion")
                .and_then(Value::as_str)
                .filter(|v| VERSIONS.contains(v))
                .unwrap_or(VERSIONS[VERSIONS.len() - 1]);
            Ok(
                json!({"protocolVersion":version,"capabilities":{"tools":{"listChanged":false}},"serverInfo":{"name":"MOMO 本机 MCP","version":"1.0.0"},
                "instructions":"写入与生成任务须在 MOMO 内审阅后执行。"}),
            )
        }
        "ping" => Ok(json!({})),
        "tools/list" => {
            let work = shared.work.lock().unwrap_or_else(|e| e.into_inner());
            if work.published {
                Ok(json!({"tools":work.tools}))
            } else {
                Err((-32000, "MOMO 工具目录尚未发布".into()))
            }
        }
        "tools/call" => call_tool(&params, shared),
        _ => Err((-32601, "不支持此 MCP 方法".into())),
    };
    (
        200,
        Some(match result {
            Ok(result) => json!({"jsonrpc":"2.0","id":id,"result":result}),
            Err((code, message)) => rpc_error(id, code, &message),
        }),
    )
}
fn call_tool(params: &Value, shared: &Shared) -> Result<Value, (i32, String)> {
    let name = params
        .get("name")
        .and_then(Value::as_str)
        .ok_or_else(|| (-32602, "缺少 MCP 工具名称".into()))?;
    let arguments = params
        .get("arguments")
        .cloned()
        .unwrap_or_else(|| json!({}));
    if !arguments.is_object() {
        return Err((-32602, "MCP 工具参数必须是对象".into()));
    }
    let (sender, receiver) = mpsc::channel();
    {
        let mut work = shared.work.lock().unwrap_or_else(|e| e.into_inner());
        work.prune();
        if shared.stopped.load(Ordering::Acquire) {
            return Err((-32000, "本机 MCP 服务已停止".into()));
        }
        if !work.published {
            return Err((-32000, "MOMO 工具目录尚未发布".into()));
        }
        if !work
            .tools
            .iter()
            .any(|t| t.get("name").and_then(Value::as_str) == Some(name))
        {
            return Err((-32602, "未知 MCP 工具".into()));
        }
        if !work.ready() {
            return Err((-32000, "MOMO 前端执行器未就绪".into()));
        }
        if work.pending.len() >= MAX_PENDING {
            return Err((-32000, "本机 MCP 待处理队列已满".into()));
        }
        work.sequence = work.sequence.wrapping_add(1);
        // 每次服务独立前缀避免停服重启后旧 complete 命中新任务。
        let id = format!("{}-{}", shared.instance, work.sequence);
        work.pending.insert(
            id.clone(),
            Pending {
                call: Call {
                    id: id.clone(),
                    name: name.into(),
                    arguments,
                    expires_at: 0,
                },
                deadline: Instant::now() + CALL_TIMEOUT,
                result: sender,
            },
        );
        work.queue.push_back(id);
    }
    loop {
        match receiver.recv_timeout(Duration::from_millis(100)) {
            Ok(result) => return result.map_err(|message| (-32000, message)),
            Err(mpsc::RecvTimeoutError::Disconnected) => {
                return Err((-32000, "MOMO 前端执行器连接已关闭".into()))
            }
            Err(mpsc::RecvTimeoutError::Timeout) => {
                shared
                    .work
                    .lock()
                    .unwrap_or_else(|e| e.into_inner())
                    .prune();
            }
        }
    }
}
fn respond(stream: &mut TcpStream, status: u16, value: Option<Value>) {
    let body = value
        .and_then(|v| serde_json::to_vec(&v).ok())
        .unwrap_or_default();
    let reason = match status {
        200 => "OK",
        202 => "Accepted",
        400 => "Bad Request",
        401 => "Unauthorized",
        403 => "Forbidden",
        404 => "Not Found",
        405 => "Method Not Allowed",
        408 => "Request Timeout",
        411 => "Length Required",
        413 => "Payload Too Large",
        415 => "Unsupported Media Type",
        417 => "Expectation Failed",
        431 => "Request Header Fields Too Large",
        503 => "Service Unavailable",
        _ => "Error",
    };
    let mut headers = format!("HTTP/1.1 {status} {reason}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\n", body.len());
    if status == 405 {
        headers.push_str("Allow: POST\r\n");
    }
    if status == 401 {
        headers.push_str("WWW-Authenticate: Bearer\r\n");
    }
    headers.push_str("\r\n");
    let _ = stream
        .write_all(headers.as_bytes())
        .and_then(|_| stream.write_all(&body))
        .and_then(|_| stream.flush());
    let _ = stream.shutdown(Shutdown::Write);
}
