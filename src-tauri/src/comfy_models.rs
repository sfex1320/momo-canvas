//! 外挂 ComfyUI 模型目录：只读扫描文件头；登记仅修改 ComfyUI 路径配置中的 MOMO 管理段。
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeSet, VecDeque},
    fs::{self, File},
    io::Read,
    path::Path,
    time::{SystemTime, UNIX_EPOCH},
};

const MAX_DIRS: usize = 800;
const MAX_FILES: usize = 6000;
const MAX_DEPTH: usize = 12;
const MAX_HEADER: u64 = 4 * 1024 * 1024;
const BEGIN: &str = "# MOMO_EXTERNAL_MODELS_BEGIN";
const END: &str = "# MOMO_EXTERNAL_MODELS_END";
const CATEGORIES: &[&str] = &[
    "loras",
    "checkpoints",
    "diffusion_models",
    "text_encoders",
    "vae",
    "controlnet",
    "upscale_models",
    "clip_vision",
    "embeddings",
    "model_patches",
    "audio_encoders",
];

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ComfyModelFile {
    path: String,
    relative_path: String,
    folder: String,
    category: String,
    base_model: Option<String>,
    size_bytes: u64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelFolderRegistration {
    category: String,
    path: String,
}

fn category_from_path(path: &Path) -> Option<&'static str> {
    for part in path.parent()?.components().rev() {
        let name = part.as_os_str().to_string_lossy().to_ascii_lowercase();
        let category = match name.as_str() {
            "lora" | "loras" | "lycoris" => "loras",
            "checkpoint" | "checkpoints" | "stable-diffusion" => "checkpoints",
            "diffusion_models" | "diffusion-models" | "unet" => "diffusion_models",
            "clip" | "text_encoder" | "text_encoders" => "text_encoders",
            "vae" => "vae",
            "controlnet" | "t2i_adapter" => "controlnet",
            "upscale_models" | "esrgan" | "realesrgan" => "upscale_models",
            "clip_vision" => "clip_vision",
            "embeddings" => "embeddings",
            "model_patches" => "model_patches",
            "audio_encoders" => "audio_encoders",
            _ => continue,
        };
        return Some(category);
    }
    None
}

fn safetensors_header(path: &Path) -> Option<serde_json::Value> {
    if path.extension()?.to_string_lossy().to_ascii_lowercase() != "safetensors" {
        return None;
    }
    let mut file = File::open(path).ok()?;
    let mut size = [0u8; 8];
    file.read_exact(&mut size).ok()?;
    let length = u64::from_le_bytes(size);
    if length == 0 || length > MAX_HEADER {
        return None;
    }
    let mut bytes = vec![0u8; length as usize];
    file.read_exact(&mut bytes).ok()?;
    serde_json::from_slice(&bytes).ok()
}

fn classify_file(path: &Path) -> (String, Option<String>) {
    let hint = category_from_path(path);
    let header = safetensors_header(path);
    let base_model = header
        .as_ref()
        .and_then(|h| h.get("__metadata__"))
        .and_then(|m| {
            m.get("ss_base_model_version")
                .or_else(|| m.get("modelspec.architecture"))
        })
        .and_then(|v| v.as_str())
        .map(str::to_owned);
    let keys: Vec<&str> = header
        .as_ref()
        .and_then(|h| h.as_object())
        .map(|o| o.keys().map(String::as_str).collect())
        .unwrap_or_default();
    let has = |part: &str| {
        keys.iter()
            .any(|key| key.to_ascii_lowercase().contains(part))
    };
    let detected = if has("lora_a")
        || has("lora_b")
        || has("lora_up")
        || has("lora_down")
        || has("lokr_")
        || has("hada_")
    {
        Some("loras")
    } else if has("first_stage_model") && has("model.diffusion_model") {
        Some("checkpoints")
    } else if has("diffusion_model") || has("transformer_blocks") {
        Some("diffusion_models")
    } else if has("text_model") || has("text_encoder") {
        Some("text_encoders")
    } else if has("encoder.") && has("decoder.") {
        Some("vae")
    } else {
        None
    };
    (
        detected.or(hint).unwrap_or("unknown").to_string(),
        base_model,
    )
}

fn supported(path: &Path) -> bool {
    matches!(
        path.extension()
            .and_then(|e| e.to_str())
            .map(str::to_ascii_lowercase)
            .as_deref(),
        Some("safetensors" | "ckpt" | "pt" | "pth" | "bin" | "sft" | "gguf")
    )
}

fn scan_folder(root: &Path) -> Result<Vec<ComfyModelFile>, String> {
    if !root.is_dir() {
        return Err("模型目录不存在或当前无法访问；网络共享请先在系统中连接并验证权限".into());
    }
    let mut queue = VecDeque::from([(root.to_path_buf(), 0usize)]);
    let mut files = Vec::new();
    let mut dirs = 0;
    while let Some((dir, depth)) = queue.pop_front() {
        dirs += 1;
        if dirs > MAX_DIRS {
            return Err(format!("目录超过 {MAX_DIRS} 个，请选择更具体的模型文件夹"));
        }
        let entries =
            fs::read_dir(&dir).map_err(|e| format!("读取目录失败（{}）：{e}", dir.display()))?;
        for entry in entries {
            let entry = entry.map_err(|e| format!("读取模型目录条目失败：{e}"))?;
            let path = entry.path();
            let ty = entry
                .file_type()
                .map_err(|e| format!("读取文件类型失败：{e}"))?;
            if ty.is_symlink() {
                continue;
            }
            if ty.is_dir() {
                let name = entry.file_name().to_string_lossy().to_string();
                if !name.starts_with('.') && name != "__pycache__" {
                    if depth >= MAX_DEPTH {
                        return Err(format!("模型目录超过 {MAX_DEPTH} 层，请选择更具体的子目录"));
                    }
                    queue.push_back((path, depth + 1));
                }
                continue;
            }
            if !ty.is_file() || !supported(&path) {
                continue;
            }
            if files.len() >= MAX_FILES {
                return Err(format!("模型文件超过 {MAX_FILES} 个，请选择更具体的文件夹"));
            }
            let (category, base_model) = classify_file(&path);
            let relative = path
                .strip_prefix(root)
                .unwrap_or(&path)
                .to_string_lossy()
                .replace('\\', "/");
            let folder = path.parent().unwrap_or(root).to_string_lossy().into_owned();
            let size_bytes = entry.metadata().map(|m| m.len()).unwrap_or(0);
            files.push(ComfyModelFile {
                path: path.to_string_lossy().into_owned(),
                relative_path: relative,
                folder,
                category,
                base_model,
                size_bytes,
            });
        }
    }
    files.sort_by(|a, b| {
        a.relative_path
            .to_lowercase()
            .cmp(&b.relative_path.to_lowercase())
    });
    Ok(files)
}

fn strip_managed(content: &str) -> Result<String, String> {
    match (content.find(BEGIN), content.find(END)) {
        (None, None) => Ok(content.to_owned()),
        (Some(start), Some(end)) if end >= start => {
            let mut after = end + END.len();
            if content[after..].starts_with("\r\n") {
                after += 2;
            } else if content[after..].starts_with('\n') {
                after += 1;
            }
            Ok(format!("{}{}", &content[..start], &content[after..]))
        }
        _ => Err("ComfyUI 模型路径配置中的 MOMO 管理段不完整，未改动文件，请手动检查".into()),
    }
}

fn register_paths(root: &Path, folders: &[ModelFolderRegistration]) -> Result<String, String> {
    if !root.join("main.py").is_file() || !root.join("folder_paths.py").is_file() {
        return Err("所选目录不是 ComfyUI 程序根目录（应包含 main.py 和 folder_paths.py）".into());
    }
    if folders.len() > 200 {
        return Err("要登记的目录过多，请缩小模型库范围".into());
    }
    let mut valid = BTreeSet::new();
    let default_models = root
        .join("models")
        .canonicalize()
        .ok()
        .map(|p| p.to_string_lossy().replace('\\', "/").to_ascii_lowercase());
    for folder in folders {
        if !CATEGORIES.contains(&folder.category.as_str()) {
            return Err(format!("不支持登记的模型类型：{}", folder.category));
        }
        let path = Path::new(&folder.path);
        if !path.is_absolute() || !path.is_dir() {
            return Err(format!("模型目录不可访问：{}", folder.path));
        }
        let canonical = path
            .canonicalize()
            .map_err(|e| format!("模型目录不可访问（{}）：{e}", folder.path))?;
        let normalized = canonical.to_string_lossy().replace('\\', "/");
        let existing = default_models.as_ref().is_some_and(|base| {
            let p = normalized.to_ascii_lowercase();
            let names: Vec<&str> = match folder.category.as_str() {
                "diffusion_models" => vec!["diffusion_models", "unet"],
                "text_encoders" => vec!["text_encoders", "clip"],
                "controlnet" => vec!["controlnet", "t2i_adapter"],
                other => vec![other],
            };
            names.iter().any(|name| {
                p == format!("{base}/{name}") || p.starts_with(&format!("{base}/{name}/"))
            })
        });
        // Windows canonicalize 会转成 \\?\ 设备路径；写给 Python 的 YAML 保留用户选择的盘符/UNC 路径。
        if !existing {
            valid.insert((
                folder.category.clone(),
                path.to_string_lossy().replace('\\', "/"),
            ));
        }
    }
    let config = root.join("extra_model_paths.yaml");
    let original = if config.exists() {
        fs::read_to_string(&config).map_err(|e| format!("读取 ComfyUI 路径配置失败：{e}"))?
    } else {
        String::new()
    };
    let mut result = strip_managed(&original)?;
    if !valid.is_empty() {
        if !result.is_empty() && !result.ends_with('\n') {
            result.push('\n');
        }
        result.push_str(BEGIN);
        result.push('\n');
        for (index, (category, path)) in valid.iter().enumerate() {
            result.push_str(&format!(
                "momo_external_{index}:\n  base_path: {}\n  {category}: .\n",
                serde_json::to_string(path).map_err(|e| e.to_string())?
            ));
        }
        result.push_str(END);
        result.push('\n');
    }
    if result == original {
        return Ok(config.to_string_lossy().into_owned());
    }
    if config.exists() {
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_err(|e| e.to_string())?
            .as_secs();
        let backup = root.join(format!("extra_model_paths.yaml.momo-backup-{stamp}"));
        fs::copy(&config, backup)
            .map_err(|e| format!("备份现有 ComfyUI 路径配置失败，未修改原文件：{e}"))?;
    }
    let tmp = root.join(format!(
        "extra_model_paths.yaml.momo-{}.tmp",
        std::process::id()
    ));
    fs::write(&tmp, result).map_err(|e| format!("写入临时配置失败：{e}"))?;
    #[cfg(windows)]
    if config.exists() {
        use windows::core::PCWSTR;
        use windows::Win32::Storage::FileSystem::ReplaceFileW;
        let wide = |path: &Path| -> Vec<u16> {
            use std::os::windows::ffi::OsStrExt;
            path.as_os_str().encode_wide().chain(Some(0)).collect()
        };
        let target_w = wide(&config);
        let temp_w = wide(&tmp);
        unsafe {
            ReplaceFileW(
                PCWSTR(target_w.as_ptr()),
                PCWSTR(temp_w.as_ptr()),
                None,
                Default::default(),
                None,
                None,
            )
        }
        .map_err(|e| format!("替换 ComfyUI 路径配置失败（原文件保留）：{e}"))?;
        return Ok(config.to_string_lossy().into_owned());
    }
    fs::rename(&tmp, &config).map_err(|e| format!("保存 ComfyUI 路径配置失败：{e}"))?;
    Ok(config.to_string_lossy().into_owned())
}

#[tauri::command]
pub async fn comfy_model_scan(directory: String) -> Result<Vec<ComfyModelFile>, String> {
    tauri::async_runtime::spawn_blocking(move || scan_folder(Path::new(&directory)))
        .await
        .map_err(|e| format!("模型扫描任务异常：{e}"))?
}

#[tauri::command]
pub async fn comfy_model_register(
    comfy_root: String,
    folders: Vec<ModelFolderRegistration>,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || register_paths(Path::new(&comfy_root), &folders))
        .await
        .map_err(|e| format!("模型路径登记任务异常：{e}"))?
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        fs,
        path::PathBuf,
        time::{SystemTime, UNIX_EPOCH},
    };

    fn temp_root() -> PathBuf {
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let path = std::env::temp_dir().join(format!(
            "momo-comfy-model-test-{}-{stamp}",
            std::process::id()
        ));
        fs::create_dir_all(&path).unwrap();
        path
    }

    #[test]
    fn scans_lora_header_without_loading_weights() {
        let root = temp_root();
        let dir = root.join("mixed");
        fs::create_dir_all(&dir).unwrap();
        let header = br#"{"__metadata__":{"ss_base_model_version":"qwen_image_2"},"diffusion_model.block.lora_A.weight":{"dtype":"F16","shape":[1],"data_offsets":[0,2]}}"#;
        let mut bytes = (header.len() as u64).to_le_bytes().to_vec();
        bytes.extend_from_slice(header);
        bytes.extend_from_slice(&[0, 0]);
        fs::write(dir.join("Qwen.safetensors"), bytes).unwrap();
        let files = scan_folder(&root).unwrap();
        assert_eq!(files.len(), 1);
        assert_eq!(files[0].category, "loras");
        assert_eq!(files[0].base_model.as_deref(), Some("qwen_image_2"));
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn registration_preserves_existing_yaml_and_can_remove_managed_block() {
        let root = temp_root();
        fs::write(root.join("main.py"), "").unwrap();
        fs::write(root.join("folder_paths.py"), "").unwrap();
        fs::write(
            root.join("extra_model_paths.yaml"),
            "user_models:\n  base_path: C:/user\n  loras: .\n",
        )
        .unwrap();
        let models = temp_root();
        let entry = ModelFolderRegistration {
            category: "loras".into(),
            path: models.to_string_lossy().into_owned(),
        };
        register_paths(&root, std::slice::from_ref(&entry)).unwrap();
        let config = fs::read_to_string(root.join("extra_model_paths.yaml")).unwrap();
        assert!(config.contains("user_models:"));
        assert!(config.contains("# MOMO_EXTERNAL_MODELS_BEGIN"));
        assert!(config.contains("loras: ."));
        register_paths(&root, std::slice::from_ref(&entry)).unwrap();
        assert_eq!(
            fs::read_to_string(root.join("extra_model_paths.yaml")).unwrap(),
            config
        );
        register_paths(&root, &[]).unwrap();
        let cleaned = fs::read_to_string(root.join("extra_model_paths.yaml")).unwrap();
        assert!(cleaned.contains("user_models:"));
        assert!(!cleaned.contains("# MOMO_EXTERNAL_MODELS_BEGIN"));
        fs::remove_dir_all(root).unwrap();
        fs::remove_dir_all(models).unwrap();
    }
}
