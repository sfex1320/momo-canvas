use super::{home, local_path};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    env, fs,
    path::{Path, PathBuf},
    sync::{Mutex, OnceLock},
    time::Duration,
};
use sysinfo::System;

#[derive(Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
struct Bindings {
    comfy_root: Option<PathBuf>,
    python: Option<PathBuf>,
    ffmpeg: Option<PathBuf>,
    comfy_port: Option<u16>,
}

#[cfg(windows)]
fn gpu_list() -> Vec<Value> {
    use windows::{
        core::{s, w, IUnknown, Interface, GUID, HRESULT},
        Win32::{
            Foundation::FreeLibrary,
            Graphics::{
                Direct3D::D3D_FEATURE_LEVEL_11_0,
                Direct3D12::{D3D12CreateDevice, ID3D12Device},
                Dxgi::{CreateDXGIFactory1, IDXGIFactory1},
            },
            System::LibraryLoader::{GetProcAddress, LoadLibraryExW, LOAD_LIBRARY_SEARCH_SYSTEM32},
        },
    };
    let mut out = Vec::new();
    // 只加载系统目录的 DirectML。实际创建设备，避免仅凭 DLL 存在误报支持。
    unsafe {
        let Ok(factory) = CreateDXGIFactory1::<IDXGIFactory1>() else {
            return out;
        };
        let library = LoadLibraryExW(w!("DirectML.dll"), None, LOAD_LIBRARY_SEARCH_SYSTEM32).ok();
        let create = library.and_then(|lib| GetProcAddress(lib, s!("DMLCreateDevice")));
        for index in 0..32 {
            let Ok(adapter) = factory.EnumAdapters1(index) else {
                break;
            };
            let Ok(desc) = adapter.GetDesc1() else {
                continue;
            };
            if desc.Flags & 2 != 0 {
                continue;
            }
            let mut device: Option<ID3D12Device> = None;
            let direct_ml = create.is_some_and(|create| {
                if D3D12CreateDevice(&adapter, D3D_FEATURE_LEVEL_11_0, &mut device).is_err() {
                    return false;
                }
                let Some(d3d) = device.as_ref() else {
                    return false;
                };
                type Create = unsafe extern "system" fn(
                    *mut std::ffi::c_void,
                    u32,
                    *const GUID,
                    *mut *mut std::ffi::c_void,
                ) -> HRESULT;
                let create: Create = std::mem::transmute(create);
                let mut dml = std::ptr::null_mut();
                let iid = GUID::from_u128(0x6dbd6437_96fd_423f_a98c_ae5e7c2a573f);
                let result = create(d3d.as_raw(), 0, &iid, &mut dml);
                if result.is_err() || dml.is_null() {
                    return false;
                }
                drop(IUnknown::from_raw(dml));
                true
            });
            let end = desc
                .Description
                .iter()
                .position(|c| *c == 0)
                .unwrap_or(desc.Description.len());
            out.push(json!({"name":String::from_utf16_lossy(&desc.Description[..end]), "vramTotal":desc.DedicatedVideoMemory,
                "directMl":direct_ml, "source":"DXGI", "util":null,"vramUsed":null}));
        }
        if let Some(lib) = library {
            let _ = FreeLibrary(lib);
        }
    }
    out
}
#[cfg(not(windows))]
fn gpu_list() -> Vec<Value> {
    Vec::new()
}

fn gpus() -> &'static [Value] {
    static GPUS: OnceLock<Vec<Value>> = OnceLock::new();
    GPUS.get_or_init(gpu_list)
}

pub(crate) fn gpu_vendor() -> &'static str {
    let has = |brand: &str| {
        gpus().iter().any(|g| {
            g["name"]
                .as_str()
                .is_some_and(|n| n.to_ascii_lowercase().contains(brand))
        })
    };
    if has("nvidia") {
        "nvidia"
    } else if has("amd") || has("radeon") {
        "amd"
    } else {
        "other"
    }
}

pub async fn stats() -> Result<Value, String> {
    tokio::task::spawn_blocking(|| {
        static SYS: OnceLock<Mutex<System>> = OnceLock::new();
        let mut sys = SYS.get_or_init(|| Mutex::new(System::new())).lock().map_err(|_|"采样器不可用")?;
        if sys.cpus().is_empty() {
            sys.refresh_cpu_usage(); std::thread::sleep(sysinfo::MINIMUM_CPU_UPDATE_INTERVAL);
        }
        sys.refresh_cpu_usage(); sys.refresh_memory();
        let gpu = gpus().iter().max_by_key(|g| g["vramTotal"].as_u64());
        Ok(json!({"cpu":sys.global_cpu_usage(),"memUsed":sys.used_memory(),"memTotal":sys.total_memory(),
            "cpuSource":"sysinfo","memSource":"sysinfo","gpuName":gpu.map(|v| &v["name"]),
            "vramTotal":gpu.map(|v| &v["vramTotal"]),"vramUsed":null,"gpuUtil":null,"gpus":gpus()}))
    }).await.map_err(|_|"无法采样系统状态")?
}

fn owned_file(path: &Path) -> bool {
    local_path(path) && fs::symlink_metadata(path).is_ok_and(|m| m.is_file() && m.len() > 0)
}

fn children(base: &Path) -> impl Iterator<Item = PathBuf> {
    fs::read_dir(base)
        .into_iter()
        .flatten()
        .take(128)
        .flatten()
        .filter(|e| e.file_type().is_ok_and(|t| t.is_dir() && !t.is_symlink()))
        .map(|e| e.path())
}

fn first(roots: &[(PathBuf, &'static str)], names: &[&str]) -> Option<(PathBuf, &'static str)> {
    roots
        .iter()
        .filter(|(root, _)| local_path(root))
        .find_map(|(root, layer)| {
            names
                .iter()
                .map(|n| root.join(n))
                .find(|p| owned_file(p))
                .map(|p| (p, *layer))
        })
}

fn env_path(key: &str) -> Option<PathBuf> {
    env::var_os(key)
        .map(PathBuf::from)
        .filter(|p| local_path(p))
}

#[cfg(windows)]
fn registry_python() -> Vec<PathBuf> {
    use windows::{
        core::{w, PCWSTR, PWSTR},
        Win32::{Foundation::ERROR_SUCCESS, System::Registry::*},
    };
    let mut result = Vec::new();
    // PEP 514 默认 CPython 注册位置，读取两个视图，无须启动 py 或 Python。
    for hive in [HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE] {
        for view in [KEY_WOW64_64KEY, KEY_WOW64_32KEY] {
            unsafe {
                let mut key = HKEY::default();
                if RegOpenKeyExW(
                    hive,
                    w!("Software\\Python\\PythonCore"),
                    None,
                    KEY_READ | view,
                    &mut key,
                ) != ERROR_SUCCESS
                {
                    continue;
                }
                for i in 0..128 {
                    let mut ver = [0u16; 256];
                    let mut n = ver.len() as u32;
                    if RegEnumKeyExW(
                        key,
                        i,
                        Some(PWSTR(ver.as_mut_ptr())),
                        &mut n,
                        None,
                        None,
                        None,
                        None,
                    ) != ERROR_SUCCESS
                    {
                        break;
                    }
                    let version = String::from_utf16_lossy(&ver[..n as usize]);
                    let sub: Vec<_> = format!("{version}\\InstallPath")
                        .encode_utf16()
                        .chain(Some(0))
                        .collect();
                    let mut data = [0u16; 2048];
                    let mut bytes = (data.len() * 2) as u32;
                    if RegGetValueW(
                        key,
                        PCWSTR(sub.as_ptr()),
                        PCWSTR::null(),
                        RRF_RT_REG_SZ,
                        None,
                        Some(data.as_mut_ptr().cast()),
                        Some(&mut bytes),
                    ) == ERROR_SUCCESS
                    {
                        let end = data.iter().position(|v| *v == 0).unwrap_or(data.len());
                        let p = PathBuf::from(String::from_utf16_lossy(&data[..end]));
                        if local_path(&p) {
                            result.push(p);
                        }
                    }
                }
                let _ = RegCloseKey(key);
            }
        }
    }
    result
}

#[cfg(windows)]
fn fixed_drives() -> impl Iterator<Item = char> {
    use windows::{
        core::PCWSTR,
        Win32::Storage::FileSystem::{GetDriveTypeW, GetLogicalDrives},
    };
    let bits = unsafe { GetLogicalDrives() };
    (b'A'..=b'Z')
        .filter(move |letter| {
            let root = [u16::from(*letter), 58, 92, 0];
            bits & (1 << (letter - b'A')) != 0
                && unsafe { GetDriveTypeW(PCWSTR(root.as_ptr())) } == 3
        })
        .map(char::from)
}

fn search_roots(bind: &Bindings) -> Vec<(PathBuf, &'static str)> {
    let mut roots = Vec::new();
    if let Some(root) = bind.comfy_root.as_ref().filter(|p| local_path(p)) {
        roots.push((root.clone(), "custom"));
    }
    for key in ["comfyDir", "directRoot", "directory"] {
        roots.extend(
            super::desktop_setting_paths(key)
                .into_iter()
                .map(|p| (p, "system")),
        );
    }
    for dir in super::desktop_roots() {
        roots.push((dir.join("runtimes"), "managed"));
        roots.push((dir, "system"));
    }
    if let Some(data) = env_path("APPDATA") {
        roots.push((data.join("MOMO/runtimes"), "managed"));
    }
    if let Ok(data) = home() {
        roots.push((data.join("runtimes/comfy-portable"), "managed"));
        roots.push((data.join("runtimes"), "managed"));
    }
    if let Some(local) = env_path("LOCALAPPDATA") {
        roots.push((local.join("Programs/ComfyUI"), "system"));
        roots.extend(children(&local.join("Programs/Python")).map(|p| (p, "system")));
    }
    if let Some(data) = env_path("APPDATA") {
        roots.extend(children(&data.join("uv/python")).map(|p| (p, "system")));
    }
    if let Some(profile) = env_path("USERPROFILE") {
        for sub in [
            "ComfyUI",
            "miniconda3",
            "anaconda3",
            "scoop/apps/ffmpeg/current/bin",
        ] {
            roots.push((profile.join(sub), "system"));
        }
    }
    #[cfg(windows)]
    roots.extend(registry_python().into_iter().map(|p| (p, "system")));
    if let Some(conda) = env_path("CONDA_PREFIX") {
        roots.push((conda, "system"))
    }
    if let Some(path) = env::var_os("PATH") {
        roots.extend(
            env::split_paths(&path)
                .filter(|p| local_path(p) && !p.ends_with("WindowsApps"))
                .take(128)
                .map(|p| (p, "system")),
        );
    }
    // 有界探测常见包名，只查询子路径，不对裸盘符调用 metadata。
    #[cfg(windows)]
    for drive in fixed_drives() {
        for sub in [
            "ComfyUI",
            "ComfyUI_windows_portable",
            "AI/ComfyUI",
            "AI/ComfyUI_windows_portable",
            "绘世/ComfyUI",
            "秋叶/ComfyUI",
        ] {
            roots.push((PathBuf::from(format!("{drive}:/{sub}")), "system"));
        }
    }
    roots
}

fn comfy_location(roots: &[(PathBuf, &'static str)]) -> Option<(PathBuf, PathBuf, &'static str)> {
    roots.iter().find_map(|(install, source)| {
        ["ComfyUI/main.py", "main.py"]
            .iter()
            .map(|sub| install.join(sub))
            .find(|entry| {
                owned_file(entry)
                    && (*source == "custom"
                        || entry.parent().is_some_and(|p| p.join("comfy").is_dir()))
            })
            .map(|entry| (install.clone(), entry, *source))
    })
}

pub(crate) fn discover_comfy() -> Option<PathBuf> {
    comfy_location(&search_roots(&Bindings::default())).map(|v| v.0)
}

fn files(bind: &Bindings) -> Value {
    let roots = search_roots(bind);
    let manual = |p: &Option<PathBuf>| {
        p.as_ref()
            .filter(|p| owned_file(p))
            .map(|p| (p.clone(), "manual"))
    };
    let python = first(
        &roots,
        &[
            "python.exe",
            "python/python.exe",
            "python_embeded/python.exe",
            ".venv/Scripts/python.exe",
        ],
    )
    .or_else(|| manual(&bind.python));
    let ffmpeg = media_file(&roots, bind, false);
    let ffprobe = media_file(&roots, bind, true);
    let comfy = comfy_location(&roots).map(|(_, main, source)| (main, source));
    let node = |item: &Option<(PathBuf, &str)>| json!({"available":item.is_some(),"path":item.as_ref().map(|t|&t.0),"source":item.as_ref().map(|t|t.1)});
    let root = comfy.as_ref().and_then(|(p, _)| p.parent());
    let launcher_python =
        comfy_location(&roots).and_then(|(root, _, _)| crate::comfy::bound_python(&root));
    let checkpoints = root.is_some_and(|p| {
        fs::read_dir(p.join("models/checkpoints"))
            .into_iter()
            .flatten()
            .take(256)
            .flatten()
            .any(|e| {
                e.file_type().is_ok_and(|f| f.is_file())
                    && e.path().extension().is_some_and(|x| {
                        ["safetensors", "ckpt", "pt"]
                            .contains(&x.to_string_lossy().to_lowercase().as_str())
                    })
            })
    });
    json!({"gpu":{"available":!gpus().is_empty(),"adapters":gpus(),"directMl":gpus().iter().any(|g|g["directMl"]==true)},
        "python":node(&python),"ffmpeg":node(&ffmpeg),"ffprobe":node(&ffprobe),"comfyui":{"available":comfy.is_some(),"path":comfy.as_ref().map(|p|&p.0),"source":comfy.as_ref().map(|p|p.1),"launchPython":launcher_python},
        "capabilities":{"checkpoints":checkpoints,"customNodes":root.is_some_and(|p| p.join("custom_nodes").is_dir())}})
}

async fn bindings() -> Result<Bindings, String> {
    let config = home()?.join("config.json");
    Ok(match tokio::fs::read(config).await {
        Ok(bytes) => {
            serde_json::from_slice::<Bindings>(&bytes).map_err(|_| "运行环境配置格式无效")?
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Bindings::default(),
        Err(_) => return Err("无法读取运行环境配置".into()),
    })
}

fn media_file(
    roots: &[(PathBuf, &'static str)],
    bind: &Bindings,
    probe: bool,
) -> Option<(PathBuf, &'static str)> {
    let name = if probe { "ffprobe" } else { "ffmpeg" };
    let exe = format!("{name}{}", std::env::consts::EXE_SUFFIX);
    let manual = bind.ffmpeg.as_ref().and_then(|p| {
        let path = if probe {
            p.with_file_name(&exe)
        } else {
            p.clone()
        };
        owned_file(&path).then_some((path, "manual"))
    });
    first(
        roots,
        &[&exe, &format!("ffmpeg/bin/{exe}"), &format!("bin/{exe}")],
    )
    .or(manual)
}

pub async fn media_tool(probe: bool) -> Result<PathBuf, String> {
    let bind = bindings().await?;
    tokio::task::spawn_blocking(move || media_file(&search_roots(&bind), &bind, probe))
        .await
        .map_err(|_| "媒体工具检测失败")?
        .map(|(p, _)| p)
        .ok_or_else(|| {
            let name = if probe { "ffprobe" } else { "ffmpeg" };
            format!("未找到 {name}，请到设置页的运行环境中下载完整 FFmpeg 工具包。")
        })
}

pub async fn snapshot() -> Result<Value, String> {
    let bind = bindings().await?;
    let port = crate::comfy::active_port()
        .await
        .or(bind.comfy_port.filter(|p| *p > 0))
        .unwrap_or(8188);
    let client = reqwest::Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_millis(800))
        .build()
        .map_err(|_| "无法创建本机检测客户端")?;
    let probe = async {
        let mut r = client
            .get(format!("http://127.0.0.1:{port}/system_stats"))
            .send()
            .await
            .ok()?;
        if !r.status().is_success() {
            return None;
        }
        let mut bytes = Vec::new();
        while let Some(chunk) = r.chunk().await.ok()? {
            if bytes.len() + chunk.len() > 131072 {
                return None;
            }
            bytes.extend_from_slice(&chunk);
        }
        let v: Value = serde_json::from_slice(&bytes).ok()?;
        (v["system"].is_object() && v["devices"].is_array()).then_some(port)
    };
    let (hot, detected, models, llm) = tokio::join!(
        probe,
        tokio::task::spawn_blocking(move || files(&bind)),
        super::models::installed_models(),
        super::models::detect_llm()
    );
    let mut out = detected.map_err(|_| "环境检测失败")?;
    out["comfyui"]["port"] = json!(hot);
    out["comfyui"]["running"] = json!(hot.is_some());
    if hot.is_some() {
        out["comfyui"]["available"] = json!(true);
        out["comfyui"]["source"] = json!("running");
    }
    let model_error = models.as_ref().err().cloned();
    let models = models.unwrap_or(Value::Null);
    let sr = &models["localsr-photo-s"];
    let gpu = out["gpu"]["adapters"]
        .as_array()
        .and_then(|a| {
            a.iter()
                .max_by_key(|g| (g["directMl"] == true, g["vramTotal"].as_u64()))
        })
        .cloned()
        .unwrap_or(Value::Null);
    let name = gpu["name"].as_str().unwrap_or("未检测到显卡");
    let lower = name.to_lowercase();
    let vendor = if lower.contains("nvidia") {
        "nvidia"
    } else if lower.contains("amd") || lower.contains("radeon") {
        "amd"
    } else if lower.contains("intel") {
        "intel"
    } else {
        "unknown"
    };
    out["gpu"]["name"] = json!(name);
    out["gpu"]["vendor"] = json!(vendor);
    out["gpu"]["vramMb"] = json!(gpu["vramTotal"].as_u64().unwrap_or(0) / 1024 / 1024);
    out["gpu"]["supportsDirectMl"] = json!(gpu["directMl"] == true);
    out["gpu"]["supportsCuda"] = json!(false);
    let engine = |id: &str,
                  name: &str,
                  ready: bool,
                  partial: bool,
                  path: &Value,
                  source: &Value,
                  missing: &str| {
        let source = match source.as_str() {
            Some("running") => "running_port",
            Some("manual") => "custom",
            Some(s) => s,
            None => "none",
        };
        json!({"id":id,"name":name,"status":if ready {"ready"} else if partial {"partial"} else {"missing"},
            "source":source,"detectedPath":path,"summary":if ready {"本机已就绪"} else {missing},
            "missingItems":if ready {vec![]} else {vec![json!({"id":id,"name":missing})]}})
    };
    let py = &out["python"];
    let media = &out["ffmpeg"];
    let comfy = &out["comfyui"];
    let has_model = sr["downloaded"] == true || sr["bundled"] == true;
    let has_gpu = out["gpu"]["directMl"] == true;
    out["engines"] = json!([
        engine(
            "gpuUpscale",
            "本地 GPU 超分",
            has_gpu && has_model,
            has_model || has_gpu,
            &sr["path"],
            &json!(if has_model { "managed" } else { "none" }),
            if !has_gpu {
                "需要支持 DirectML 的显卡与驱动"
            } else {
                "缺少 LocalSR 超分模型"
            }
        ),
        engine(
            "pythonCore",
            "绿色 Python",
            py["available"] == true,
            false,
            &py["path"],
            &py["source"],
            "缺少 Python 解释器"
        ),
        engine(
            "comfyCore",
            "ComfyUI 后台引擎",
            hot.is_some() || comfy["launchPython"].is_string(),
            comfy["available"] == true,
            &comfy["path"],
            &comfy["source"],
            "需要 ComfyUI 与安装目录内的 Python 环境"
        ),
        engine(
            "mediaTools",
            "本地媒体工具",
            media["available"] == true && out["ffprobe"]["available"] == true,
            media["available"] == true || out["ffprobe"]["available"] == true,
            &media["path"],
            &media["source"],
            "需要 FFmpeg 与 FFprobe"
        )
    ]);
    out["models"] = models;
    if let Some(error) = model_error {
        out["engines"][0]["status"] = json!("error");
        out["engines"][0]["summary"] = json!(error);
    }
    out["localLlm"] = llm.unwrap_or_else(|error| json!({"error":error}));
    Ok(out)
}
