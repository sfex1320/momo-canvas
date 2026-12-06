//! Offline lineart runs only the fixed bundled script in the configured ComfyUI environment.
use crate::{comfy_launcher::direct_runtime, production_tools};
use serde_json::{json, Value};
use std::{
    fs,
    path::{Path, PathBuf},
    sync::{atomic::AtomicBool, Arc},
};
use tauri::{ipc::Channel, Manager};

fn find_install(config_file: &Path) -> Result<(PathBuf, PathBuf), String> {
    let setup = "请先在设置中选择本机 ComfyUI 安装目录";
    if fs::metadata(config_file).map_err(|_| setup)?.len() > 128 * 1024 {
        return Err(setup.into());
    }
    let text = fs::read(config_file).map_err(|_| setup)?;
    let config: Value = serde_json::from_slice(&text).map_err(|_| setup)?;
    let saved = &config["v1"];
    let configured = saved["directRoot"]
        .as_str()
        .filter(|p| !p.trim().is_empty())
        .or_else(|| saved["directory"].as_str())
        .ok_or(setup)?;
    // Check syntax before probing any drive-relative or network path.
    let configured = Path::new(configured);
    if !configured.is_absolute()
        || configured
            .to_string_lossy()
            .replace('/', r"\")
            .starts_with(r"\\")
    {
        return Err(setup.into());
    }
    let root = configured.canonicalize().map_err(|_| setup)?;
    let candidate_parent = root
        .file_name()
        .filter(|n| n.eq_ignore_ascii_case("ComfyUI"))
        .and_then(|_| root.parent());
    let (python, main) = direct_runtime(&root)
        .or_else(|| candidate_parent.and_then(direct_runtime))
        .ok_or("没有找到该 ComfyUI 安装配套的 Python，检查便携包或虚拟环境目录")?;
    let plugin = main
        .parent()
        .ok_or(setup)?
        .join("custom_nodes/comfyui_controlnet_aux");
    if !plugin
        .join("src/custom_controlnet_aux/lineart/__init__.py")
        .is_file()
    {
        return Err("该 ComfyUI 环境未安装支持的 comfyui_controlnet_aux 线稿节点".into());
    }
    let weights = plugin.join("ckpts/lllyasviel/Annotators");
    for name in ["sk_model.pth", "sk_model2.pth"] {
        // Both published model files have this exact size. Inference still checks SHA-256.
        if !fs::metadata(weights.join(name)).is_ok_and(|m| m.is_file() && m.len() == 17_173_511) {
            return Err(format!(
                "本机缺少线稿权重 {name}，可改选「从原图提取」或画布线稿"
            ));
        }
    }
    Ok((python, weights))
}

#[tauri::command]
pub async fn texture_line_installation(app: tauri::AppHandle) -> Result<(), String> {
    let config = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("comfy-runtime.json");
    tauri::async_runtime::spawn_blocking(move || find_install(&config).map(|_| ()))
        .await
        .map_err(|e| e.to_string())?
}

fn run(config: &Path, image: Option<String>, flag: &AtomicBool) -> Result<Value, String> {
    let (python, weights) = find_install(config)?;
    let request = json!({"image": image, "weights": weights});
    production_tools::run_fixed_script(
        python.to_str().ok_or("Python 路径无效")?,
        request,
        flag,
        include_str!("texture_line.py"),
        true,
    )
}

#[tauri::command]
pub async fn texture_line_job(
    app: tauri::AppHandle,
    task_id: String,
    image: Option<String>,
    ready: Channel<()>,
) -> Result<Value, String> {
    if !task_id.starts_with("texture-line-")
        || task_id.len() > 80
        || !task_id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    {
        return Err("本机线稿任务编号无效".into());
    }
    if image
        .as_ref()
        .is_some_and(|p| p.is_empty() || p.len() > 132 * 1024 * 1024)
    {
        return Err("线稿输入超过本机支持大小".into());
    }
    let config = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("comfy-runtime.json");
    let flag = Arc::new(AtomicBool::new(false));
    {
        let mut tasks = production_tools::tasks()
            .lock()
            .map_err(|_| "本机任务状态不可用")?;
        if tasks.keys().any(|key| key.starts_with("texture-line-")) {
            return Err("已有本机精简线稿任务，请等待完成".into());
        }
        tasks.insert(task_id.clone(), flag.clone());
    }
    // A cancellation that arrived before registration gets replayed by the caller on ready.
    let _ = ready.send(());
    let result = tauri::async_runtime::spawn_blocking(move || run(&config, image, &flag)).await;
    if let Ok(mut tasks) = production_tools::tasks().lock() {
        tasks.remove(&task_id);
    }
    result.map_err(|e| format!("本机线稿执行失败：{e}"))?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn missing_settings_are_actionable() {
        assert!(find_install(Path::new("no-such-texture-config"))
            .unwrap_err()
            .contains("ComfyUI"));
    }
    #[test]
    fn metadata_probe_never_launches_and_rejects_partial_weights() {
        let id = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let root =
            std::env::temp_dir().join(format!("momo-line-layout-{}-{id}", std::process::id()));
        fs::create_dir(&root).unwrap();
        let fake = |suffix: &str, size: u64| {
            let path = root.join(suffix);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::File::create(path).unwrap().set_len(size).unwrap();
        };
        fake("python/python.exe", 1);
        fake("ComfyUI/main.py", 0);
        let plugin = "ComfyUI/custom_nodes/comfyui_controlnet_aux";
        fake(
            &format!("{plugin}/src/custom_controlnet_aux/lineart/__init__.py"),
            0,
        );
        let config = root.join("comfy-runtime.json");
        fs::write(
            &config,
            serde_json::to_vec(&json!({"v1":{"directory":&root}})).unwrap(),
        )
        .unwrap();
        let weights = format!("{plugin}/ckpts/lllyasviel/Annotators");
        assert!(find_install(&config).is_err());
        fake(&format!("{weights}/sk_model.pth"), 17_173_511);
        fake(&format!("{weights}/sk_model2.pth"), 50);
        assert!(find_install(&config).is_err());
        fake(&format!("{weights}/sk_model2.pth"), 17_173_511);
        assert!(find_install(&config).is_ok());
        fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn actual_offline_render_and_cancel() {
        use base64::{engine::general_purpose::STANDARD, Engine};
        use std::{sync::atomic::Ordering, time::Duration};
        let Ok(input) = std::env::var("MOMO_QA_LINE_PNG") else {
            return;
        };
        let config = PathBuf::from(std::env::var("MOMO_QA_LINE_CONFIG").unwrap());
        let expected = std::fs::read(std::env::var("MOMO_QA_LINE_EXPECTED").unwrap()).unwrap();
        let flag = Arc::new(AtomicBool::new(false));
        assert_eq!(run(&config, None, &flag).unwrap()["available"], true);
        let png = STANDARD.encode(std::fs::read(input).unwrap());
        let result = run(&config, Some(png.clone()), &flag).unwrap();
        assert_eq!(
            [result["width"].as_u64(), result["height"].as_u64()],
            [Some(1536), Some(864)]
        );
        assert_eq!(
            STANDARD.decode(result["png"].as_str().unwrap()).unwrap(),
            expected
        );
        let kill = flag.clone();
        let stopper = std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(850));
            kill.store(true, Ordering::SeqCst);
        });
        assert!(run(&config, Some(png), &flag).unwrap_err().contains("停止"));
        stopper.join().unwrap();
    }
}
