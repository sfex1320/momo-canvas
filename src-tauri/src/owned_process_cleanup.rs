//! 只回收调用方登记的自有Child；退出清理共用一个截止时间，不在UI线程等待锁或wait()。
use std::{collections::HashMap, process::Child, sync::{Arc, Mutex, TryLockError, atomic::{AtomicBool, Ordering}}, time::{Duration, Instant}};

pub(crate) type Registry = Mutex<HashMap<String, Arc<Mutex<Child>>>>;
pub(crate) const CLEANUP_LIMIT: Duration = Duration::from_millis(750);

#[derive(Debug, Default)]
pub(crate) struct CleanupReport {
    pub stopped: usize,
    pub pending: usize,
    pub failed: usize,
    pub registry_busy: bool,
}
impl CleanupReport {
    pub fn complete(&self) -> bool { self.pending == 0 && self.failed == 0 && !self.registry_busy }
}

// 每轮先处理所有可用句柄；一条忙锁不能阻止其它自有进程收到终止信号。
fn settle(children: Vec<Arc<Mutex<Child>>>, deadline: Instant) -> CleanupReport {
    let mut report = CleanupReport::default();
    let mut pending: Vec<_> = children.into_iter().map(|child| (child, false)).collect();
    while !pending.is_empty() && Instant::now() < deadline {
        let mut next = Vec::new();
        for (child, signaled) in pending {
            if Instant::now() >= deadline { next.push((child, signaled)); continue; }
            match child.try_lock() {
                Ok(mut process) => match process.try_wait() {
                    Ok(Some(_)) => report.stopped += 1,
                    Err(_) => report.failed += 1,
                    Ok(None) => {
                        if !signaled && process.kill().is_err() {
                            // 终止可能与自然退出竞速；只有真实退出回执才能算回收。
                            if matches!(process.try_wait(), Ok(Some(_))) { report.stopped += 1; }
                            else { report.failed += 1; }
                        } else { next.push((child.clone(), true)); }
                    }
                },
                Err(TryLockError::WouldBlock) => next.push((child.clone(), signaled)),
                Err(TryLockError::Poisoned(_)) => report.failed += 1,
            };
        }
        pending = next;
        if !pending.is_empty() { std::thread::sleep(Duration::from_millis(5).min(deadline.saturating_duration_since(Instant::now()))); }
    }
    report.pending = pending.len();
    report
}

pub(crate) fn stop_child(child: &Arc<Mutex<Child>>, limit: Duration) -> CleanupReport {
    settle(vec![child.clone()], Instant::now() + limit)
}

pub(crate) fn stop_registered(registry: &Registry, limit: Duration) -> CleanupReport {
    let deadline = Instant::now() + limit;
    let children = loop {
        match registry.try_lock() {
            Ok(guard) => break guard.values().cloned().collect(),
            Err(TryLockError::Poisoned(_)) => return CleanupReport { registry_busy: true, failed: 1, ..Default::default() },
            Err(TryLockError::WouldBlock) if Instant::now() < deadline => std::thread::sleep(Duration::from_millis(5)),
            Err(TryLockError::WouldBlock) => return CleanupReport { registry_busy: true, ..Default::default() },
        }
    }; // 总表锁在等待任何Child之前释放；未确认回收的条目仍由原调用方保留追踪。
    settle(children, deadline)
}

// 登记门与退出快照使用同一总表锁。spawn只在后台worker调用；退出端仍受自己的截止时间保护。
pub(crate) fn spawn_registered(registry: &Registry, closing: &AtomicBool, id: String, spawn: impl FnOnce() -> std::io::Result<Child>) -> Result<Arc<Mutex<Child>>, String> {
    let child = {
        let mut entries = registry.lock().map_err(|_| "自有子进程登记表不可用")?;
        if closing.load(Ordering::Acquire) { return Err("应用正在退出，未启动新的本地子进程".into()); }
        if entries.contains_key(&id) { return Err("同ID自有子进程尚未确认回收，不能覆盖追踪".into()); }
        let child = Arc::new(Mutex::new(spawn().map_err(|error| format!("本地子进程启动失败：{error}"))?));
        entries.insert(id.clone(), child.clone()); child
    };
    // 退出可能在spawn期间到达；即便退出快照因总表忙而超时，worker仍负责本次迟到child。
    if closing.load(Ordering::Acquire) {
        let cleanup = stop_child(&child, CLEANUP_LIMIT);
        if cleanup.complete() {
            if let Ok(mut entries) = registry.try_lock() {
                if entries.get(&id).is_some_and(|entry| Arc::ptr_eq(entry, &child)) { entries.remove(&id); }
            }
        }
        return Err(if cleanup.complete() { "应用正在退出，已回收本次本地子进程".into() } else { "应用正在退出，本地子进程回收未确认，保留追踪".into() });
    }
    Ok(child)
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;
    use std::{process::{Command, Stdio}, os::windows::process::CommandExt};
    fn sleeper() -> Arc<Mutex<Child>> {
        Arc::new(Mutex::new(Command::new("powershell.exe").args(["-NoProfile", "-NonInteractive", "-Command", "Start-Sleep -Seconds 30"])
            .creation_flags(0x08000000).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).spawn().unwrap()))
    }
    // 失败断言前也回收测试自己启动的进程；从不扫描或终止未登记进程。
    fn finish(child: &Arc<Mutex<Child>>) {
        let mut child = child.lock().unwrap(); let _ = child.kill(); let _ = child.wait();
    }
    #[test]
    fn busy_child_does_not_block_other_owned_child_or_registry() {
        let a = sleeper(); let b = sleeper(); let outside = sleeper();
        let registry = Arc::new(Mutex::new(HashMap::from([("busy".into(), a.clone()), ("available".into(), b.clone())])));
        let held = a.lock().unwrap(); let reg = registry.clone();
        let (tx, rx) = std::sync::mpsc::channel();
        let thread = std::thread::spawn(move || { let report = stop_registered(&reg, Duration::from_millis(200)); tx.send(report).unwrap(); });
        let result = rx.recv_timeout(Duration::from_millis(700));
        let table_unlocked = registry.try_lock().is_ok();
        let other_alive = outside.lock().unwrap().try_wait().unwrap().is_none();
        drop(held); thread.join().unwrap(); finish(&a); finish(&b); finish(&outside);
        let report = result.expect("锁争用不能无限阻塞退出回调");
        assert_eq!(report.stopped, 1); assert_eq!(report.pending, 1); assert!(!report.complete());
        assert!(table_unlocked); assert!(other_alive, "未登记进程不得终止");
    }
    #[test]
    fn busy_registry_has_a_deadline() {
        let registry = Arc::new(Mutex::new(HashMap::new())); let held = registry.lock().unwrap(); let reg = registry.clone();
        let (tx, rx) = std::sync::mpsc::channel(); let thread = std::thread::spawn(move || tx.send(stop_registered(&reg, Duration::from_millis(80))).unwrap());
        let result = rx.recv_timeout(Duration::from_millis(500)); drop(held); thread.join().unwrap();
        assert!(result.unwrap().registry_busy);
    }
    #[test]
    fn stopped_child_is_reaped_and_repeat_cleanup_is_safe() {
        let child = sleeper(); let first = stop_child(&child, CLEANUP_LIMIT); let exited = child.lock().unwrap().try_wait().unwrap().is_some();
        let second = stop_child(&child, CLEANUP_LIMIT); finish(&child);
        assert!(first.complete() && second.complete()); assert!(exited);
    }
    #[test]
    fn closing_gate_does_not_spawn_or_replace_pending_id() {
        let registry = Mutex::new(HashMap::new()); let closing = AtomicBool::new(true);
        let called = AtomicBool::new(false);
        let result = spawn_registered(&registry, &closing, "late".into(), || { called.store(true, Ordering::SeqCst); unreachable!() });
        assert!(result.is_err()); assert!(!called.load(Ordering::SeqCst)); assert!(registry.lock().unwrap().is_empty());
        let child = sleeper(); registry.lock().unwrap().insert("original".into(), child.clone()); closing.store(false, Ordering::Release);
        let result = spawn_registered(&registry, &closing, "original".into(), || { called.store(true, Ordering::SeqCst); unreachable!() });
        let original = Arc::ptr_eq(registry.lock().unwrap().get("original").unwrap(), &child); finish(&child);
        assert!(result.is_err()); assert!(!called.load(Ordering::SeqCst)); assert!(original);
    }
    #[test]
    fn shutdown_during_spawn_reports_busy_and_late_child_is_reaped() {
        let registry = Arc::new(Mutex::new(HashMap::new())); let closing = Arc::new(AtomicBool::new(false));
        let (entered, ready) = std::sync::mpsc::channel(); let (release, gate) = std::sync::mpsc::channel();
        let reg = registry.clone(); let state = closing.clone();
        let thread = std::thread::spawn(move || spawn_registered(&reg, &state, "in-flight".into(), || {
            entered.send(()).unwrap(); gate.recv().unwrap();
            use std::os::windows::process::CommandExt;
            Command::new("powershell.exe").args(["-NoProfile", "-NonInteractive", "-Command", "Start-Sleep -Seconds 30"])
                .creation_flags(0x08000000).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).spawn()
        }));
        ready.recv_timeout(Duration::from_secs(2)).unwrap(); closing.store(true, Ordering::Release);
        let report = stop_registered(&registry, Duration::from_millis(60)); release.send(()).unwrap();
        let result = thread.join().unwrap();
        // 异常断言前也回收本测试登记的任何残留；真实迟到进程必须已经有退出回执才会remove。
        let retained = registry.lock().unwrap().values().cloned().collect::<Vec<_>>(); for child in &retained { finish(child); }
        assert!(report.registry_busy && !report.complete()); assert!(result.unwrap_err().contains("已回收")); assert!(retained.is_empty());
    }
}
