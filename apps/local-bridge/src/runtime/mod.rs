mod detect;
pub(crate) mod engine;
mod install;
pub(crate) mod models;
pub(crate) use detect::discover_comfy;
pub(crate) use detect::gpu_vendor;
pub(crate) use detect::media_tool;

use serde_json::Value;
use std::path::{Component, Path, PathBuf};

pub async fn rpc(command: &str, params: Value, origin: &str) -> Result<Value, String> {
    match command {
        "runtime_env_detect" => detect::snapshot().await,
        "system_stats" => detect::stats().await,
        "runtime_install_component" => install::run(params, origin).await,
        "runtime_install_prepare" => engine::prepare(&params).await,
        "runtime_install_progress" => install::progress(&params),
        "runtime_mirror_cancel" => install::cancel(params),
        "local_models_status"
        | "local_model_delete"
        | "local_model_download"
        | "local_llm_detect" => models::rpc(command, params, origin).await,
        _ => Err("未登记的环境命令".into()),
    }
}

fn desktop_roots() -> Vec<PathBuf> {
    ["APPDATA", "LOCALAPPDATA"]
        .iter()
        .filter_map(std::env::var_os)
        .map(PathBuf::from)
        .filter(|p| local_path(p))
        .flat_map(|p| [p.join("MOMO"), p.join("site.jinpengi.momo")])
        .collect()
}

// 桌面版 Store 以版本号作为键，早期配置直接将字段保存在顶层。
fn desktop_setting_paths(key: &str) -> Vec<PathBuf> {
    let mut paths = Vec::new();
    for root in desktop_roots() {
        for file in ["settings.json", "comfy-runtime.json"] {
            let path = root.join(file);
            if !std::fs::metadata(&path).is_ok_and(|m| m.is_file() && m.len() <= 8 << 20) {
                continue;
            }
            let Some(value) = std::fs::read(path)
                .ok()
                .and_then(|bytes| serde_json::from_slice::<Value>(&bytes).ok())
            else {
                continue;
            };
            let current = ["v4", "v3", "v2", "v1"]
                .iter()
                .find_map(|version| value.get(*version))
                .unwrap_or(&value);
            if let Some(path) = current[key]
                .as_str()
                .map(PathBuf::from)
                .filter(|p| local_path(p))
            {
                paths.push(path);
            }
        }
    }
    paths
}

// 不把盘符、UNC、设备路径、父目录或相对路径当成本地组件位置。
fn local_path(path: &Path) -> bool {
    if !path.is_absolute()
        || path.file_name().is_none()
        || path.components().any(|c| matches!(c, Component::ParentDir))
    {
        return false;
    }
    #[cfg(windows)]
    if !matches!(path.components().next(), Some(Component::Prefix(p)) if matches!(p.kind(), std::path::Prefix::Disk(_)))
    {
        return false;
    }
    true
}

pub(crate) fn home() -> Result<PathBuf, String> {
    let data = PathBuf::from(std::env::var_os("APPDATA").ok_or("缺少 APPDATA")?);
    if !local_path(&data) {
        return Err("应用数据目录无效".into());
    }
    let dir = data.join("momo-local-bridge");
    if std::fs::symlink_metadata(&dir).is_ok_and(|m| !m.is_dir() || install::link(&m)) {
        return Err("本机配置目录不能是链接或重解析点".into());
    }
    Ok(dir)
}
