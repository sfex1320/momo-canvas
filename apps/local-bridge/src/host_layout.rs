//! 双端同源宿主无损排版桥（Local Bridge 接入层，M1 共享 `src-tauri/src/host_layout`）。

#[allow(dead_code)]
#[path = "../../../src-tauri/src/host_layout/mod.rs"]
mod inner;
#[allow(unused_imports)]
pub use inner::*;

use serde_json::Value;

pub async fn rpc(cmd: &str, params: Value) -> Result<Value, String> {
    match cmd {
        "host_layout_detect" => {
            let status = tokio::task::spawn_blocking(detect_host_apps)
                .await
                .map_err(|e| format!("宿主探测任务异常：{e}"))?;
            serde_json::to_value(status).map_err(|e| format!("序列化探测结果失败：{e}"))
        }
        "host_layout_execute" => {
            let mut params = params;
            let payload = params
                .as_object_mut()
                .and_then(|obj| obj.remove("job"))
                .unwrap_or(params);
            let job: HostLayoutJob = serde_json::from_value(payload)
                .map_err(|e| format!("解析宿主排版任务参数失败：{e}"))?;
            let result = tokio::task::spawn_blocking(move || execute_host_layout(&job))
                .await
                .map_err(|e| format!("宿主排版任务异常：{e}"))??;
            serde_json::to_value(result).map_err(|e| format!("序列化排版结果失败：{e}"))
        }
        "host_layout_stage_assets" => {
            #[derive(serde::Deserialize)]
            struct StageParams {
                items: Vec<StageAssetItem>,
            }
            let args: StageParams =
                serde_json::from_value(params).map_err(|e| format!("解析素材落盘参数失败：{e}"))?;
            let result = tokio::task::spawn_blocking(move || stage_assets(args.items))
                .await
                .map_err(|e| format!("素材落盘任务异常：{e}"))??;
            serde_json::to_value(result).map_err(|e| format!("序列化素材落盘结果失败：{e}"))
        }
        _ => Err("不支持的宿主排版本地命令".into()),
    }
}
