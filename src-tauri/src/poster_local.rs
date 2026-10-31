//! 独立 CPU 图片处理进程；海报 OCR/修补与场景 SAM 2.1 批量分面共享任务隔离及取消通道。
//! 调用者只能提供图片字节，不能指定程序、脚本或输出路径。
//! scene_refine 的 geometryOnly 复用旧轮廓估计消失方向，不加载 SAM 权重。
use std::{collections::HashMap, fs, process::{Child, Command, Stdio}, sync::{Arc, LazyLock, Mutex, atomic::{AtomicBool, Ordering}}, time::{Duration, Instant}};
use tauri::Manager;
use base64::Engine;

static SHUTTING_DOWN: AtomicBool = AtomicBool::new(false);
static CHILDREN: LazyLock<Mutex<HashMap<String, Arc<Mutex<Child>>>>> = LazyLock::new(|| Mutex::new(HashMap::new()));
fn valid_id(id: &str) -> bool { !id.is_empty() && id.len() <= 80 && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_') }

#[tauri::command]
pub fn poster_cancel(task_id: String) {
    if let Some(child) = CHILDREN.lock().unwrap().get(&task_id) { let _ = child.lock().unwrap().kill(); }
}
pub fn stop_all() {
    SHUTTING_DOWN.store(true, Ordering::Release);
    let report = crate::owned_process_cleanup::stop_registered(&CHILDREN, crate::owned_process_cleanup::CLEANUP_LIMIT);
    crate::runtime_log::record(&format!("海报退出回收 {report:?}"));
}

#[tauri::command]
pub async fn poster_local(app: tauri::AppHandle, task_id: String, operation: String, source: Vec<u8>, mask: Vec<u8>) -> Result<serde_json::Value,String> {
    if SHUTTING_DOWN.load(Ordering::Acquire) { return Err("应用正在退出，未启动新的本地海报任务".into()); }
    if !valid_id(&task_id) || !["fonts", "ocr", "inpaint", "inpaint_lama", "erase_alpha", "scene_refine"].contains(&operation.as_str()) { return Err("无效本地处理任务".into()); }
    if source.len() > 100_000_000 || mask.len() > 100_000_000 { return Err("海报文件过大".into()); }
    let base = app.path().app_data_dir().map_err(|e|e.to_string())?.join("poster");
    tauri::async_runtime::spawn_blocking(move || {
        let runtime = base.join("runtime/Scripts/python.exe");
        if !runtime.is_file() { return Err("本地海报环境未安装，请运行 tools/poster/setup.ps1；仍可人工录入文字".into()); }
        fs::create_dir_all(base.join("tasks")).map_err(|e|e.to_string())?;
        let root = base.join("tasks").join(&task_id);
        // create_dir 防止同 id 并发覆盖；任务路径只由白名单 id 生成。
        fs::create_dir(&root).map_err(|e|format!("无法创建海报任务：{e}"))?;
        let mut active_child = None;
        let result = (|| -> Result<serde_json::Value,String> {
            fs::write(root.join("worker.py"), include_str!("../../tools/poster/worker.py")).map_err(|e|e.to_string())?;
            fs::write(root.join("scene_worker.py"), include_str!("../../tools/poster/scene_worker.py")).map_err(|e|e.to_string())?;
            fs::write(root.join("request.json"), serde_json::json!({"operation":operation}).to_string()).map_err(|e|e.to_string())?;
            fs::write(root.join("source.png"), source).map_err(|e|e.to_string())?;
            fs::write(root.join("mask.png"), mask).map_err(|e|e.to_string())?;
            let log = fs::File::create(root.join("worker.log")).map_err(|e|e.to_string())?;
            let mut cmd = Command::new(runtime);
            cmd.arg(root.join("worker.py")).arg(&root).env("PYTHONUTF8","1").env("MOMO_POSTER_MODELS",base.join("models")).stdin(Stdio::null()).stdout(Stdio::null()).stderr(log);
            #[cfg(windows)] { use std::os::windows::process::CommandExt; cmd.creation_flags(0x08000000); }
            let child = crate::owned_process_cleanup::spawn_registered(&CHILDREN, &SHUTTING_DOWN, task_id.clone(), || cmd.spawn())?;
            active_child = Some(child.clone());
            let start = Instant::now();
            let status = loop {
                if let Some(status) = child.lock().unwrap().try_wait().map_err(|e|e.to_string())? { break status; }
                if start.elapsed() > Duration::from_secs(600) { return Err("本地海报任务超时".into()); }
                std::thread::sleep(Duration::from_millis(100));
            };
            if !status.success() {
                let log = fs::read_to_string(root.join("worker.log")).unwrap_or_default();
                return Err(format!("本地海报处理失败或已停止：{}", log.lines().rev().take(3).collect::<Vec<_>>().join(" ").chars().take(800).collect::<String>()));
            }
            let mut value: serde_json::Value = serde_json::from_slice(&fs::read(root.join("result.json")).map_err(|e|e.to_string())?).map_err(|e|e.to_string())?;
            if value["image"] == true {
                let bytes = fs::read(root.join("result.png")).map_err(|e|e.to_string())?;
                value["src"] = format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes)).into();
            }
            Ok(value)
        })();
        if active_child.is_none() && CHILDREN.lock().unwrap().contains_key(&task_id) {
            return Err("本地海报任务启动尚待核对，保留子进程追踪及任务目录".into());
        }
        if let Some(child) = active_child {
            let cleanup = crate::owned_process_cleanup::stop_child(&child, crate::owned_process_cleanup::CLEANUP_LIMIT);
            if !cleanup.complete() {
                crate::runtime_log::record(&format!("海报任务回收未确认 {cleanup:?}"));
                return Err("本地海报子进程回收未确认，保留追踪及任务目录".into());
            }
        }
        CHILDREN.lock().unwrap().remove(&task_id);
        // root 从固定 base/tasks 与白名单 id 构造，不接受客户端路径。
        let _=fs::remove_dir_all(root);
        result
    }).await.map_err(|e|e.to_string())?
}

#[cfg(test)] mod tests {
 use super::*;
 #[test] fn task_paths_are_bounded() { assert!(valid_id("poster_a-123")); for id in ["../x", "a/b", "a\\b", "", "."] { assert!(!valid_id(id)); } }
 #[cfg(windows)]
 #[test] fn cancel_only_owns_requested_process() {
  use std::os::windows::process::CommandExt;
  fn sleeper()->Arc<Mutex<Child>> { Arc::new(Mutex::new(Command::new("powershell.exe").args(["-NoProfile","-NonInteractive","-Command","Start-Sleep -Seconds 30"]).creation_flags(0x08000000).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).spawn().unwrap())) }
  let a=sleeper();let b=sleeper();
  CHILDREN.lock().unwrap().insert("qa_cancel_owned".into(),a.clone());
  CHILDREN.lock().unwrap().insert("qa_keep_other".into(),b.clone());
  poster_cancel("qa_cancel_owned".into());
  let stopped=!a.lock().unwrap().wait().unwrap().success();
  let other_alive=b.lock().unwrap().try_wait().unwrap().is_none();
  {let mut child=b.lock().unwrap();let _=child.kill();let _=child.wait();}
  CHILDREN.lock().unwrap().remove("qa_cancel_owned");CHILDREN.lock().unwrap().remove("qa_keep_other");
  assert!(stopped);assert!(other_alive,"取消不得终止其它任务");
 }
}
