//! 最小生命周期诊断：只记进程、退出码和 panic 位置/栈，不记录对话、图片或凭据。
use std::{fs::OpenOptions, io::Write, path::{Path, PathBuf}, sync::OnceLock, time::{SystemTime, UNIX_EPOCH}};
use tauri::Manager;
static LOG_PATH: OnceLock<PathBuf> = OnceLock::new();

fn append(path: &Path, event: &str) {
    if std::fs::metadata(path).is_ok_and(|m| m.len() > 1_048_576) {
        let _ = std::fs::copy(path, path.with_extension("previous.log"));
        let _ = OpenOptions::new().write(true).truncate(true).open(path);
    }
    if let Ok(mut file) = OpenOptions::new().create(true).append(true).open(path) {
        let time = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_millis();
        let _ = writeln!(file, "{time} pid={} {event}", std::process::id());
    }
}
pub fn record(event: &str) {
    if let Some(path) = LOG_PATH.get() { append(path, event); }
}
pub fn install(app: &tauri::AppHandle, profile: Option<&Path>) {
    if let Ok(dir) = profile.map(Path::to_path_buf).map(Ok).unwrap_or_else(|| app.path().app_data_dir()) {
        let _ = std::fs::create_dir_all(&dir);
        if LOG_PATH.set(dir.join("runtime.log")).is_err() { return; }
        record("启动");
        let previous = std::panic::take_hook();
        std::panic::set_hook(Box::new(move |info| {
            record(&format!("Rust panic 位置={}\n{}", info.location().map(ToString::to_string).unwrap_or_default(), std::backtrace::Backtrace::force_capture()));
            previous(info);
        }));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn lifecycle_records_survive_multiple_events() {
        let path = std::env::temp_dir().join(format!("momo-runtime-{}.log", std::process::id()));
        append(&path, "启动");
        append(&path, "退出 code=-1");
        let text = std::fs::read_to_string(&path).unwrap();
        assert!(text.contains("启动") && text.contains("退出 code=-1"));
        std::fs::remove_file(path).unwrap();
    }
}
