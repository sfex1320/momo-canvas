//! 原生矢量worker专有进程门；不改变旧Python/Inkvec helper。
use std::{path::Path, sync::atomic::AtomicBool, time::Duration};

#[cfg(windows)]
pub(super) fn run(
    exe: &Path,
    args: &[String],
    cwd: &Path,
    timeout: Duration,
    cancel: &AtomicBool,
) -> Result<(), String> {
    use crate::media_process::{spawn_media_with_options, MediaPipes, MediaSpawnOptions};
    use std::{
        io::Read,
        sync::{atomic::Ordering, Arc},
        thread,
        time::Instant,
    };
    const LOG_LIMIT: usize = 1024 * 1024;
    const JOB_LIMIT: usize = 2 * 1024 * 1024 * 1024;
    let started = Instant::now();
    let deadline = started + timeout.min(Duration::from_secs(600));
    if cancel.load(Ordering::SeqCst) {
        return Err("已取消".into());
    }
    if Instant::now() >= deadline {
        return Err("原生矢量worker启动前超时".into());
    }
    let executable = exe
        .to_str()
        .ok_or("原生矢量worker路径不是受支持的Unicode，拒绝有损转换")?;
    let mut child = spawn_media_with_options(
        executable,
        args,
        MediaPipes::Both,
        MediaSpawnOptions {
            job_memory_limit: Some(JOB_LIMIT),
            cwd: Some(cwd),
            env_overrides: &[("RAYON_NUM_THREADS", "4")],
        },
    )
    .map_err(|e| format!("启动原生矢量worker失败：{e}"))?;
    let overflow = Arc::new(AtomicBool::new(false));
    let read_failed = Arc::new(AtomicBool::new(false));
    fn reader(
        mut pipe: std::fs::File,
        overflow: Arc<AtomicBool>,
        failed: Arc<AtomicBool>,
    ) -> std::io::Result<thread::JoinHandle<std::io::Result<Vec<u8>>>> {
        thread::Builder::new()
            .name("vector-worker-pipe".into())
            .spawn(move || {
                let mut kept = Vec::with_capacity(LOG_LIMIT + 1);
                let mut buffer = [0u8; 8192];
                loop {
                    match pipe.read(&mut buffer) {
                        Ok(0) => return Ok(kept),
                        Ok(n) => {
                            let take = n.min(LOG_LIMIT + 1 - kept.len());
                            kept.extend_from_slice(&buffer[..take]);
                            if kept.len() > LOG_LIMIT {
                                overflow.store(true, Ordering::SeqCst);
                            }
                        }
                        Err(e) if e.kind() == std::io::ErrorKind::Interrupted => continue,
                        Err(e) => {
                            failed.store(true, Ordering::SeqCst);
                            return Err(e);
                        }
                    }
                }
            })
    }
    let stdout = child.stdout.take().ok_or("原生worker缺少stdout管道")?;
    let stderr = child.stderr.take().ok_or("原生worker缺少stderr管道")?;
    let out = reader(stdout, overflow.clone(), read_failed.clone())
        .map_err(|e| format!("创建worker stdout排空线程失败：{e}"))?;
    let err = match reader(stderr, overflow.clone(), read_failed.clone()) {
        Ok(h) => h,
        Err(e) => {
            let cleanup = child.kill().and_then(|_| child.wait().map(|_| ()));
            drop(child);
            let _ = out.join();
            return Err(format!(
                "创建worker stderr排空线程失败：{e}；Job清理：{cleanup:?}"
            ));
        }
    };
    let status = loop {
        let stop = if cancel.load(Ordering::SeqCst) {
            Some("已取消".to_string())
        } else if Instant::now() >= deadline {
            Some("原生矢量worker超时，已终止本任务Job".to_string())
        } else if overflow.load(Ordering::SeqCst) {
            Some("原生矢量worker日志超过1MiB预算".to_string())
        } else if read_failed.load(Ordering::SeqCst) {
            Some("原生矢量worker管道读取失败".to_string())
        } else {
            None
        };
        if let Some(message) = stop {
            let terminated = child.kill().and_then(|_| child.wait().map(|_| ()));
            break Err(match terminated {
                Ok(()) => message,
                Err(e) => format!("{message}；Job终止/等待失败：{e}"),
            });
        }
        match child.try_wait() {
            Ok(Some(status)) => break Ok(status),
            Ok(None) => {}
            Err(e) => {
                let cleanup = child.kill().and_then(|_| child.wait().map(|_| ()));
                break Err(format!("轮询原生矢量worker失败：{e}；Job清理：{cleanup:?}"));
            }
        }
        thread::sleep(
            Duration::from_millis(100).min(deadline.saturating_duration_since(Instant::now())),
        );
    };
    // finished已在主进程退出时关闭Job；错误路径也先关本Job，再join持管道的后代。
    drop(child);
    let out_result = out.join();
    let err_result = err.join();
    let stdout = out_result
        .map_err(|_| "worker stdout排空线程异常")?
        .map_err(|e| format!("worker stdout读取失败：{e}"))?;
    let stderr = err_result
        .map_err(|_| "worker stderr排空线程异常")?
        .map_err(|e| format!("worker stderr读取失败：{e}"))?;
    let status = status?;
    if cancel.load(Ordering::SeqCst) {
        return Err("已取消".into());
    }
    if overflow.load(Ordering::SeqCst) || stdout.len() > LOG_LIMIT || stderr.len() > LOG_LIMIT {
        return Err("原生矢量worker日志超过1MiB预算".into());
    }
    if !status.success() {
        let summary: String = String::from_utf8_lossy(&stderr)
            .trim()
            .chars()
            .take(500)
            .collect();
        return Err(format!(
            "原生矢量worker退出码 {}：{}",
            status.code().unwrap_or(-1),
            if summary.is_empty() {
                "无错误输出"
            } else {
                &summary
            }
        ));
    }
    Ok(())
}

#[cfg(not(windows))]
pub(super) fn run(
    _exe: &Path,
    _args: &[String],
    _cwd: &Path,
    _timeout: Duration,
    _cancel: &AtomicBool,
) -> Result<(), String> {
    Err("当前平台不支持原生矢量worker所需的Windows Job汇总内存硬门".into())
}
