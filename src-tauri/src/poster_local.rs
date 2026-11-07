//! 海报本地任务；OCR/LaMa 分别复用一个懒加载进程，其余操作保留单次模式。
//! 客户端只能提供图片字节及受限 OCR 参数，不能指定程序、脚本或输出路径。
use std::{collections::HashMap, fs, io::{BufRead, BufReader, Write}, path::{Path, PathBuf}, process::{Child, ChildStdin, Command, Stdio}, sync::{Arc, LazyLock, Mutex, TryLockError, atomic::{AtomicBool, Ordering}, mpsc::{self, Receiver, RecvTimeoutError}}, time::{Duration, Instant}};
use tauri::Manager;
use base64::Engine;

type SharedChild = Arc<Mutex<Child>>;
static SHUTTING_DOWN: AtomicBool = AtomicBool::new(false);
static CHILDREN: LazyLock<Mutex<HashMap<String, SharedChild>>> = LazyLock::new(|| Mutex::new(HashMap::new()));
#[derive(Default)]
struct TaskControl { cancelled: AtomicBool, child: Mutex<Option<SharedChild>> }
static TASKS: LazyLock<Mutex<HashMap<String, Arc<TaskControl>>>> = LazyLock::new(|| Mutex::new(HashMap::new()));
struct Resident { child: SharedChild, input: ChildStdin, replies: Receiver<Result<serde_json::Value, String>>, runtime: PathBuf, last_used: Instant }
type WorkerSlot = Arc<Mutex<Option<Resident>>>;
static WORKERS: LazyLock<Mutex<HashMap<String, WorkerSlot>>> = LazyLock::new(|| Mutex::new(HashMap::new()));
const POSTER_IDLE_SECS: u64 = 90;
const TASK_TIMEOUT: Duration = Duration::from_secs(600);
fn valid_id(id: &str) -> bool { !id.is_empty() && id.len() <= 80 && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_') }
fn cpu_threads(cores: usize) -> usize { (cores / 2).clamp(1, 12) }
fn check_cancel(task: &TaskControl) -> Result<(), String> {
    if SHUTTING_DOWN.load(Ordering::Acquire) || task.cancelled.load(Ordering::Acquire) { Err("本地海报任务已取消".into()) } else { Ok(()) }
}
fn assign_child(task: &TaskControl, child: &SharedChild) -> Result<(), String> {
    *task.child.lock().map_err(|_| "本地任务登记不可用")? = Some(child.clone());
    if let Err(error) = check_cancel(task) { let _ = child.lock().unwrap().kill(); return Err(error); } Ok(())
}
#[tauri::command]
pub fn poster_cancel(task_id: String) {
    let task = TASKS.lock().unwrap().get(&task_id).cloned();
    if let Some(task) = task {
        task.cancelled.store(true, Ordering::Release);
        let child = task.child.lock().unwrap().clone();
        if let Some(child) = child { let _ = child.lock().unwrap().kill(); }
    }
}
pub fn stop_all() {
    SHUTTING_DOWN.store(true, Ordering::Release);
    // 总表不持锁等待进程；空闲与在途常驻进程均由既有退出回收器跟踪。
    if let Ok(tasks) = TASKS.try_lock() { for task in tasks.values() { task.cancelled.store(true, Ordering::Release); } }
    let report = crate::owned_process_cleanup::stop_registered(&CHILDREN, crate::owned_process_cleanup::CLEANUP_LIMIT);
    crate::runtime_log::record(&format!("海报退出回收 {report:?}"));
}
fn stop_owned(id: &str, child: &SharedChild) -> Result<(), String> {
    let cleanup = crate::owned_process_cleanup::stop_child(child, crate::owned_process_cleanup::CLEANUP_LIMIT);
    if !cleanup.complete() { return Err("本地海报子进程回收未确认，保留追踪及任务目录".into()); }
    let mut entries = CHILDREN.lock().map_err(|_| "本地进程登记不可用")?;
    if entries.get(id).is_some_and(|entry| Arc::ptr_eq(entry, child)) { entries.remove(id); } Ok(())
}
fn python_command(runtime: &Path, script: &Path, base: &Path) -> Command {
    let mut cmd = Command::new(runtime);
    cmd.arg("-B").arg(script).env("PYTHONUTF8", "1").env("PYTHONUNBUFFERED", "1")
        .env("MOMO_POSTER_MODELS", base.join("models")).env("MOMO_POSTER_TASKS", base.join("tasks"))
        .env("MOMO_POSTER_THREADS", cpu_threads(std::thread::available_parallelism().map(usize::from).unwrap_or(2)).to_string());
    #[cfg(windows)] { use std::os::windows::process::CommandExt; cmd.creation_flags(0x08000000); }
    cmd
}
fn receive(worker: &Resident, task: &TaskControl, timeout: Duration) -> Result<serde_json::Value, String> {
    let start = Instant::now();
    loop {
        check_cancel(task)?;
        if start.elapsed() > timeout { return Err("本地海报任务超时".into()); }
        match worker.replies.recv_timeout(Duration::from_millis(40)) {
            Ok(value) => return value,
            Err(RecvTimeoutError::Disconnected) => return Err("本地海报常驻进程已退出或崩溃，下次任务将重新启动".into()),
            Err(RecvTimeoutError::Timeout) => {},
        }
        if worker.child.lock().map_err(|_| "本地进程状态不可用")?.try_wait().map_err(|e| e.to_string())?.is_some() {
            // reader 可能尚未送完最后一行，让它在下一轮给出确定响应/断连。
            if let Ok(value) = worker.replies.recv_timeout(Duration::from_millis(40)) { return value; }
            return Err("本地海报常驻进程已退出或崩溃，下次任务将重新启动".into());
        }
    }
}
fn start_resident(mut cmd: Command, registry_id: &str, runtime: PathBuf, task: &TaskControl) -> Result<Resident, String> {
    check_cancel(task)?;
    cmd.stdin(Stdio::piped()).stdout(Stdio::piped());
    let child = crate::owned_process_cleanup::spawn_registered(&CHILDREN, &SHUTTING_DOWN, registry_id.into(), || cmd.spawn())?;
    let setup = (|| {
        assign_child(task, &child)?;
        let (input, output) = { let mut process = child.lock().map_err(|_| "本地进程不可用")?;
            (process.stdin.take().ok_or("常驻进程输入管道不可用")?, process.stdout.take().ok_or("常驻进程输出管道不可用")?) };
        let (tx, replies) = mpsc::channel();
        std::thread::spawn(move || { for line in BufReader::new(output).lines() {
            match line {
                Ok(line) => match serde_json::from_str::<serde_json::Value>(&line) {
                    Ok(value) if value.get("ready").is_some() || value.get("task").is_some() => { if tx.send(Ok(value)).is_err() { break; } },
                    // 原生 Paddle/Torch 可能绕过 Python redirect_stdout 写启动日志。
                    _ => crate::runtime_log::record(&format!("海报进程输出：{}", line.chars().take(300).collect::<String>())),
                },
                Err(error) => { let _ = tx.send(Err(error.to_string())); break; },
            }
        }});
        let worker = Resident {child: child.clone(), input, replies, runtime, last_used: Instant::now()};
        if receive(&worker, task, Duration::from_secs(15))?["ready"] != true { return Err("常驻进程没有就绪回执".into()); }
        Ok(worker)
    })();
    if setup.is_err() { stop_owned(registry_id, &child)?; *task.child.lock().unwrap() = None; }
    setup
}
fn resident_task(worker: &mut Resident, root: &Path, task: &TaskControl) -> Result<(), String> {
    assign_child(task, &worker.child)?;
    let line = serde_json::to_string(&root.to_string_lossy()).map_err(|e| e.to_string())?;
    writeln!(worker.input, "{line}").and_then(|_| worker.input.flush()).map_err(|e| format!("常驻进程输入失败：{e}"))?;
    let reply = receive(worker, task, TASK_TIMEOUT)?;
    let returned = reply["task"].as_str().map(PathBuf::from);
    if returned.as_deref().and_then(|p| fs::canonicalize(p).ok()) != fs::canonicalize(root).ok() { return Err("常驻进程任务回执不匹配".into()); }
    worker.last_used = Instant::now();
    if reply["ok"] != true { return Err(format!("本地海报处理失败：{}", reply["error"].as_str().unwrap_or("未知错误"))); }
    Ok(())
}
fn dispatch_resident(slot: &mut Option<Resident>, registry_id: &str, root: &Path, task: &TaskControl) -> Result<(), String> {
    let worker = slot.as_mut().ok_or("本地常驻进程尚未启动")?;
    let result = resident_task(worker, root, task); *task.child.lock().unwrap() = None;
    if result.is_err() { stop_owned(registry_id, &worker.child)?; *slot = None; }
    result
}
fn expire_idle(slot: &WorkerSlot, registry_id: &str, idle: Duration) -> bool {
    let Ok(mut guard) = slot.try_lock() else { return false; };
    let Some(worker) = guard.as_ref() else { return true; };
    if worker.last_used.elapsed() < idle { return false; }
    if stop_owned(registry_id, &worker.child).is_ok() { *guard = None; true } else { false }
}
fn start_idle_reaper(slot: &WorkerSlot, registry_id: String, child: &SharedChild, idle: Duration) {
    let slot = Arc::downgrade(slot); let child = Arc::downgrade(child);
    std::thread::spawn(move || loop {
        std::thread::sleep(idle.min(Duration::from_secs(1)).max(Duration::from_millis(20)));
        let (Some(slot), Some(child)) = (slot.upgrade(), child.upgrade()) else { break; };
        if let Ok(guard) = slot.try_lock() { if !guard.as_ref().is_some_and(|w| Arc::ptr_eq(&w.child, &child)) { break; } }
        if expire_idle(&slot, &registry_id, idle) { break; }
    });
}
fn single_task(mut cmd: Command, root: &Path, task_id: &str, task: &TaskControl) -> Result<(), String> {
    check_cancel(task)?;
    let log = fs::File::create(root.join("worker.log")).map_err(|e| e.to_string())?;
    cmd.arg(root).stdin(Stdio::null()).stdout(Stdio::null()).stderr(log);
    let child = crate::owned_process_cleanup::spawn_registered(&CHILDREN, &SHUTTING_DOWN, task_id.into(), || cmd.spawn())?;
    let result = (|| {
        assign_child(task, &child)?;
        let start = Instant::now();
        loop {
            check_cancel(task)?;
            if let Some(status) = child.lock().map_err(|_| "本地进程不可用")?.try_wait().map_err(|e| e.to_string())? {
                return if status.success() { Ok(()) } else { Err("本地海报处理失败或已停止".into()) };
            }
            if start.elapsed() > TASK_TIMEOUT { return Err("本地海报任务超时".into()); }
            std::thread::sleep(Duration::from_millis(40));
        }
    })();
    stop_owned(task_id, &child)?; *task.child.lock().unwrap() = None; result
}
fn run_worker(base: &Path, runtime: &Path, root: &Path, operation: &str, task_id: &str, task: &TaskControl) -> Result<(), String> {
    let script = root.join("worker.py");
    if !["ocr", "inpaint_lama"].contains(&operation) { return single_task(python_command(runtime, &script, base), root, task_id, task); }
    let slot = WORKERS.lock().map_err(|_| "本地常驻进程池不可用")?.entry(operation.into()).or_insert_with(|| Arc::new(Mutex::new(None))).clone();
    let mut guard = loop {
        check_cancel(task)?;
        match slot.try_lock() {
            Ok(guard) => break guard,
            Err(TryLockError::Poisoned(_)) => return Err("本地常驻进程池不可用".into()),
            Err(TryLockError::WouldBlock) => std::thread::sleep(Duration::from_millis(20)),
        }
    };
    let registry_id = format!("poster-worker-{operation}");
    if let Some(worker) = guard.as_ref() {
        if worker.runtime != runtime || worker.child.lock().unwrap().try_wait().map_err(|e| e.to_string())?.is_some() {
            stop_owned(&registry_id, &worker.child)?; *guard = None;
        }
    }
    if guard.is_none() {
        let log_dir = base.join("workers").join(operation); fs::create_dir_all(&log_dir).map_err(|e| e.to_string())?;
        let log = fs::OpenOptions::new().create(true).append(true).open(log_dir.join("worker.log")).map_err(|e| e.to_string())?;
        let mut cmd = python_command(runtime, &script, base); cmd.arg("--serve").stderr(log);
        match start_resident(cmd, &registry_id, runtime.into(), task) {
            Ok(worker) => {
                let idle = Duration::from_secs(std::env::var("POSTER_IDLE_SECS").ok().and_then(|s| s.parse::<u64>().ok()).unwrap_or(POSTER_IDLE_SECS).clamp(1, 3600));
                start_idle_reaper(&slot, registry_id.clone(), &worker.child, idle); *guard = Some(worker);
            },
            Err(error) => {
                check_cancel(task)?;
                // 仅在启动阶段且回收已经确认时回退；已派发任务的崩溃报错，不隐式重跑。
                if CHILDREN.lock().unwrap().contains_key(&registry_id) { return Err(error); }
                crate::runtime_log::record(&format!("海报常驻启动失败，回退单次：{error}"));
                return single_task(python_command(runtime, &script, base), root, task_id, task);
            },
        }
    }
    // 任务异常也结束当前进程，避免损坏的 Paddle/CUDA 状态污染下一件。
    dispatch_resident(&mut guard, &registry_id, root, task)
}
fn ocr_options(options: Option<serde_json::Value>) -> Result<serde_json::Value, String> {
    let Some(value) = options.filter(|v| !v.is_null()) else { return Ok(serde_json::Value::Null); };
    let mut clean = serde_json::Map::new();
    if let Some(edge) = value.get("maxLongEdge") { let n = edge.as_u64().filter(|n| (512..=4096).contains(n)).ok_or("无效 OCR 长边")?; clean.insert("maxLongEdge".into(), n.into()); }
    if let Some(mode) = value.get("tiles") { let s = mode.as_str().filter(|s| ["auto", "always", "never"].contains(s)).ok_or("无效 OCR 切块模式")?; clean.insert("tiles".into(), s.into()); }
    if let Some(height) = value.get("minTextHeight") { let n = height.as_f64().filter(|n| n.is_finite() && *n > 0. && *n <= 24000.).ok_or("无效 OCR 字高")?; clean.insert("minTextHeight".into(), n.into()); }
    Ok(clean.into())
}
#[tauri::command]
pub async fn poster_local(app: tauri::AppHandle, task_id: String, operation: String, source: Vec<u8>, mask: Vec<u8>, options: Option<serde_json::Value>) -> Result<serde_json::Value, String> {
    if SHUTTING_DOWN.load(Ordering::Acquire) { return Err("应用正在退出，未启动新的本地海报任务".into()); }
    if !valid_id(&task_id) || !["fonts", "ocr", "inpaint", "inpaint_lama", "erase_alpha", "scene_refine"].contains(&operation.as_str()) { return Err("无效本地处理任务".into()); }
    if source.len() > 100_000_000 || mask.len() > 100_000_000 { return Err("海报文件过大".into()); }
    let options = if operation == "ocr" { ocr_options(options)? } else { serde_json::Value::Null };
    let base = app.path().app_data_dir().map_err(|e| e.to_string())?.join("poster");
    let task = Arc::new(TaskControl::default());
    { let mut tasks = TASKS.lock().map_err(|_| "本地任务登记不可用")?; if tasks.contains_key(&task_id) { return Err("同ID本地海报任务正在运行".into()); } tasks.insert(task_id.clone(), task.clone()); }
    tauri::async_runtime::spawn_blocking(move || {
        let result = (|| {
            check_cancel(&task)?;
            let gpu = base.join("runtime-gpu/Scripts/python.exe");
            let runtime = if operation == "inpaint_lama" && gpu.is_file() { gpu } else { base.join("runtime/Scripts/python.exe") };
            if !runtime.is_file() { return Err("本地海报环境未安装，请运行 tools/poster/setup.ps1；仍可人工录入文字".into()); }
            fs::create_dir_all(base.join("tasks")).map_err(|e| e.to_string())?;
            let root = base.join("tasks").join(&task_id); fs::create_dir(&root).map_err(|e| format!("无法创建海报任务：{e}"))?;
            let value = (|| -> Result<serde_json::Value, String> {
                fs::write(root.join("worker.py"), include_str!("../../tools/poster/worker.py")).map_err(|e| e.to_string())?;
                fs::write(root.join("scene_worker.py"), include_str!("../../tools/poster/scene_worker.py")).map_err(|e| e.to_string())?;
                fs::write(root.join("request.json"), serde_json::json!({"operation":operation,"ocr":options}).to_string()).map_err(|e| e.to_string())?;
                fs::write(root.join("source.png"), source).map_err(|e| e.to_string())?;
                fs::write(root.join("mask.png"), mask).map_err(|e| e.to_string())?;
                run_worker(&base, &runtime, &root, &operation, &task_id, &task)?; check_cancel(&task)?;
                let mut value: serde_json::Value = serde_json::from_slice(&fs::read(root.join("result.json")).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
                if value["image"] == true { value["src"] = format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(fs::read(root.join("result.png")).map_err(|e| e.to_string())?)).into(); }
                Ok(value)
            })();
            // 目录只由固定 base/tasks 和白名单 id 构造。未确认回收时保留，便于追踪。
            let children = CHILDREN.lock().unwrap();
            if !children.contains_key(&task_id) && (value.is_ok() || !children.contains_key(&format!("poster-worker-{operation}"))) { let _ = fs::remove_dir_all(&root); }
            value
        })();
        TASKS.lock().unwrap().remove(&task_id); result
    }).await.map_err(|e| e.to_string())?
}

#[cfg(test)] mod tests {
    use super::*;
    #[test] fn task_paths_are_bounded() { assert!(valid_id("poster_a-123")); for id in ["../x", "a/b", "a\\b", "", "."] { assert!(!valid_id(id)); } }
    #[test] fn threads_and_ocr_options_are_bounded() {
        assert_eq!([0,1,2,8,24,64].map(cpu_threads), [1,1,1,4,12,12]);
        assert!(ocr_options(None).unwrap().is_null());
        assert_eq!(ocr_options(Some(serde_json::json!({"maxLongEdge":2048,"tiles":"auto","minTextHeight":18,"path":"ignored"}))).unwrap(), serde_json::json!({"maxLongEdge":2048,"tiles":"auto","minTextHeight":18.0}));
        for value in [serde_json::json!({"maxLongEdge":0}),serde_json::json!({"tiles":"unknown"}),serde_json::json!({"minTextHeight":-1})] { assert!(ocr_options(Some(value)).is_err()); }
    }
    #[cfg(windows)]
    mod resident_tests {
        use super::*;
        use std::os::windows::process::CommandExt;
        static NEXT: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);
        struct Fixture { id: String, root: PathBuf, slot: WorkerSlot }
        impl Fixture {
            fn new() -> Self {
                let id = format!("qa-poster-{}-{}", std::process::id(), NEXT.fetch_add(1, Ordering::Relaxed));
                let root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../work/build-cache/p13-fix19/rust-tests-中文").join(&id);
                fs::create_dir_all(&root).unwrap(); for name in ["normal", "slow", "crash"] { fs::create_dir(root.join(name)).unwrap(); }
                Self {id, root, slot: Arc::new(Mutex::new(None))}
            }
            fn start(&self, task: &TaskControl) -> Result<Resident, String> {
                let mut cmd = Command::new("powershell.exe");
                // 无 Python/模型依赖的真实 stdin/stdout 子进程；只写测试自有目录。
                cmd.args(["-NoProfile", "-NonInteractive", "-Command", r#"
                    [Console]::InputEncoding = [System.Text.UTF8Encoding]::new($false)
                    [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
                    [Console]::WriteLine('原生推理库启动日志')
                    [Console]::WriteLine('{"ready":true}')
                    while ($line = [Console]::ReadLine()) {
                        $taskPath = $line | ConvertFrom-Json
                        [Console]::WriteLine('原生推理库任务日志')
                        if ((Split-Path $taskPath -Leaf) -eq 'crash') { exit 7 }
                        if ((Split-Path $taskPath -Leaf) -eq 'slow') { [IO.File]::WriteAllText((Join-Path $taskPath 'entered'), 'yes'); Start-Sleep -Seconds 30 }
                        [Console]::WriteLine((@{task=$taskPath;ok=$true} | ConvertTo-Json -Compress))
                    }
                "#]).creation_flags(0x08000000).stderr(Stdio::null());
                start_resident(cmd, &self.id, PathBuf::from("qa-python"), task)
            }
            fn dispatch(&self, name: &str, task: &TaskControl) -> Result<(), String> { dispatch_resident(&mut self.slot.lock().unwrap(), &self.id, &self.root.join(name), task) }
        }
        impl Drop for Fixture {
            fn drop(&mut self) {
                let guard = self.slot.lock().unwrap_or_else(|e| e.into_inner());
                if let Some(worker) = guard.as_ref() { let _ = stop_owned(&self.id, &worker.child); }
                // 只回收本测试保存的句柄，不扫描/终止用户进程。
                if let Some(child) = CHILDREN.lock().unwrap().get(&self.id).cloned() { let _ = crate::owned_process_cleanup::stop_child(&child, crate::owned_process_cleanup::CLEANUP_LIMIT); }
            }
        }
        #[test] fn starts_reuses_and_expires_when_idle() {
            let f = Fixture::new(); let task = TaskControl::default(); let worker = f.start(&task).unwrap();
            let child = worker.child.clone(); let pid = child.lock().unwrap().id(); *f.slot.lock().unwrap() = Some(worker);
            f.dispatch("normal", &task).unwrap(); f.dispatch("normal", &task).unwrap();
            assert_eq!(f.slot.lock().unwrap().as_ref().unwrap().child.lock().unwrap().id(), pid);
            start_idle_reaper(&f.slot, f.id.clone(), &child, Duration::from_millis(80));
            let deadline = Instant::now()+Duration::from_secs(3);
            while f.slot.lock().unwrap().is_some() && Instant::now() < deadline { std::thread::sleep(Duration::from_millis(20)); }
            assert!(f.slot.lock().unwrap().is_none()); assert!(child.lock().unwrap().try_wait().unwrap().is_some()); assert!(!CHILDREN.lock().unwrap().contains_key(&f.id));
        }
        #[test] fn cancellation_kills_only_own_worker_and_allows_restart() {
            let f = Arc::new(Fixture::new()); let other = Fixture::new(); let task = Arc::new(TaskControl::default());
            *f.slot.lock().unwrap() = Some(f.start(&task).unwrap()); *other.slot.lock().unwrap() = Some(other.start(&TaskControl::default()).unwrap());
            TASKS.lock().unwrap().insert(f.id.clone(), task.clone());
            let copy = f.clone(); let control = task.clone(); let thread = std::thread::spawn(move || copy.dispatch("slow", &control));
            let deadline = Instant::now()+Duration::from_secs(4);
            while !f.root.join("slow/entered").exists() && Instant::now() < deadline { std::thread::sleep(Duration::from_millis(20)); }
            let entered = f.root.join("slow/entered").exists(); let start = Instant::now(); poster_cancel(f.id.clone()); let result = thread.join().unwrap(); TASKS.lock().unwrap().remove(&f.id);
            assert!(entered); assert!(result.is_err()); assert!(start.elapsed() < Duration::from_secs(1)); assert!(f.slot.lock().unwrap().is_none());
            assert!(other.slot.lock().unwrap().as_ref().unwrap().child.lock().unwrap().try_wait().unwrap().is_none());
            let fresh = TaskControl::default(); *f.slot.lock().unwrap() = Some(f.start(&fresh).unwrap()); f.dispatch("normal", &fresh).unwrap();
            let queued = TaskControl::default(); queued.cancelled.store(true, Ordering::Release); assert!(check_cancel(&queued).is_err());
        }
        #[test] fn crash_is_reported_and_next_task_restarts() {
            let f = Fixture::new(); let task = TaskControl::default(); let worker = f.start(&task).unwrap(); let pid = worker.child.lock().unwrap().id(); *f.slot.lock().unwrap() = Some(worker);
            assert!(f.dispatch("crash", &task).unwrap_err().contains("崩溃")); assert!(f.slot.lock().unwrap().is_none());
            let worker = f.start(&task).unwrap(); let next = worker.child.lock().unwrap().id(); *f.slot.lock().unwrap() = Some(worker); f.dispatch("normal", &task).unwrap(); assert_ne!(pid, next);
        }
        #[test] fn failed_start_is_reaped_and_single_mode_still_runs() {
            let f = Fixture::new(); let task = TaskControl::default(); let mut cmd = Command::new("powershell.exe");
            cmd.args(["-NoProfile", "-NonInteractive", "-Command", "exit 9"]).creation_flags(0x08000000).stderr(Stdio::null());
            assert!(start_resident(cmd, &f.id, "qa-python".into(), &task).is_err()); assert!(!CHILDREN.lock().unwrap().contains_key(&f.id));
            let script = f.root.join("single.ps1"); fs::write(&script, "param([string]$TaskPath)\nexit 0\n").unwrap(); let mut cmd = Command::new("powershell.exe");
            cmd.args(["-NoProfile", "-NonInteractive", "-File"]).arg(script).creation_flags(0x08000000);
            single_task(cmd, &f.root.join("normal"), &f.id, &task).unwrap(); assert!(!CHILDREN.lock().unwrap().contains_key(&f.id));
        }
    }

}
