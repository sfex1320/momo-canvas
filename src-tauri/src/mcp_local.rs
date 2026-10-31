//! Tauri 本机 MCP 生命周期与前端工作队列；令牌只经显式本机 IPC 返回。
#[path = "mcp_local_http.rs"]
mod http;
use serde::Serialize;
use serde_json::Value;
use std::sync::{Mutex, OnceLock};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalMcpInfo {
    pub port: u16,
    pub url: String,
    pub token: String,
    pub tool_count: usize,
    pub worker_ready: bool,
}
impl From<http::Info> for LocalMcpInfo {
    fn from(info: http::Info) -> Self {
        Self {
            port: info.port,
            url: format!("http://127.0.0.1:{}/mcp", info.port),
            token: info.token,
            tool_count: info.tool_count,
            worker_ready: info.worker_ready,
        }
    }
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalMcpCall {
    pub id: String,
    pub name: String,
    pub arguments: Value,
    pub expires_at: u64,
}
static SERVER: OnceLock<Mutex<Option<http::LocalServer>>> = OnceLock::new();
fn slot() -> &'static Mutex<Option<http::LocalServer>> {
    SERVER.get_or_init(|| Mutex::new(None))
}

#[tauri::command]
pub fn mcp_local_start(app: tauri::AppHandle, port: u16) -> Result<LocalMcpInfo, String> {
    use tauri::Manager;
    if port == 0 {
        return Err("本机 MCP 端口须为 1–65535".into());
    }
    let mut guard = slot().lock().unwrap_or_else(|e| e.into_inner());
    if let Some(server) = guard.as_ref() {
        let info = server.info();
        if info.port != port {
            return Err("请先停止本机 MCP 服务，再修改端口并启动".into());
        }
        return Ok(info.into());
    }
    let path = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("本机 MCP 配对目录不可用：{e}"))?
        .join("local-mcp.json");
    let token = http::load_token(&path)?;
    let server = http::LocalServer::start(port, token.clone())?;
    http::save_descriptor(&path, port, &token)?;
    let info = server.info().into();
    *guard = Some(server);
    Ok(info)
}
#[tauri::command]
pub fn mcp_local_stop() -> bool {
    let mut guard = slot().lock().unwrap_or_else(|e| e.into_inner());
    match guard.take() {
        Some(mut server) => {
            server.stop();
            true
        }
        None => false,
    }
}
#[tauri::command]
pub fn mcp_local_status() -> Option<LocalMcpInfo> {
    slot()
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .as_ref()
        .map(|server| server.info().into())
}
#[tauri::command]
pub fn mcp_local_publish(tools: Vec<Value>) -> Result<(), String> {
    let guard = slot().lock().unwrap_or_else(|e| e.into_inner());
    guard.as_ref().ok_or("本机 MCP 服务未启动")?.publish(tools)
}
#[tauri::command]
pub fn mcp_local_poll() -> Vec<LocalMcpCall> {
    slot()
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .as_ref()
        .map(|server| {
            server
                .poll()
                .into_iter()
                .map(|call| LocalMcpCall {
                    id: call.id,
                    name: call.name,
                    arguments: call.arguments,
                    expires_at: call.expires_at,
                })
                .collect()
        })
        .unwrap_or_default()
}
#[tauri::command]
pub fn mcp_local_complete(id: String, result: Value) -> bool {
    slot()
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .as_ref()
        .is_some_and(|server| server.complete(&id, result))
}
pub fn cleanup_on_exit() {
    mcp_local_stop();
}
