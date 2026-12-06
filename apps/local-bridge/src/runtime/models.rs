use super::{desktop_roots, desktop_setting_paths, install, local_path};
use reqwest::Url;
use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    path::{Path, PathBuf},
    time::Duration,
};
use tokio::{fs, sync::Mutex};

static MODEL_WRITE: Mutex<()> = Mutex::const_new(());

// 下载合同随桥接器发布，远端调用者不能替换文件名、大小或内容摘要。
const CATALOG: &[(&str, &str, u64, &str)] = &[
    (
        "localsr-photo-s",
        "4xLocalSRPhoto_PULSE-64x8.onnx",
        2490785,
        "ad4a2484e61f08298ac02838134fffabceb369932111ead60ed29837a0d11cd9",
    ),
    (
        "dejpg-realplksr-1x",
        "1xDeJPG_realplksr_otf_60_fp32_opset17.onnx",
        29613083,
        "6e445abdd309346fa930d26205ff5d61af1ddbe6cb43609301c5d5bb60368dc1",
    ),
    (
        "faceupdat-4x-fp32",
        "4xFaceUpDAT_fp32_opset17.onnx",
        64531231,
        "e02a5ac062cc5bee619a3b01bd294064063e090fbdab7dede98cf32cd353a05f",
    ),
    (
        "scrfd-2.5g",
        "scrfd_2.5g_bnkps.onnx",
        3290207,
        "bc24bb349491481c3ca793cf89306723162c280cb284c5a5e49df3760bf5c2ce",
    ),
];

#[derive(Deserialize)]
struct Model {
    id: String,
    filename: String,
    size: u64,
}

fn valid_filename(name: &str) -> bool {
    install::safe_name(name) && name.ends_with(".onnx")
}

fn appdata() -> Result<PathBuf, String> {
    std::env::var_os("APPDATA")
        .map(PathBuf::from)
        .filter(|p| local_path(p))
        .ok_or_else(|| "无法定位本机 APPDATA".into())
}

async fn write_dir() -> Result<PathBuf, String> {
    let app = install::child_dir(&appdata()?, "MOMO").await?;
    install::child_dir(&app, "models").await
}

#[cfg(windows)]
fn registered_install_dirs() -> Vec<PathBuf> {
    use windows::{
        core::w,
        Win32::{Foundation::ERROR_SUCCESS, System::Registry::*},
    };
    let mut paths = Vec::new();
    for hive in [HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE] {
        for view in [RRF_SUBKEY_WOW6464KEY, RRF_SUBKEY_WOW6432KEY] {
            let mut data = [0u16; 2048];
            let mut size = (data.len() * 2) as u32;
            let code = unsafe {
                RegGetValueW(
                    hive,
                    w!("Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\MOMO-Canvas"),
                    w!("InstallLocation"),
                    RRF_RT_REG_SZ | view,
                    None,
                    Some(data.as_mut_ptr().cast()),
                    Some(&mut size),
                )
            };
            if code == ERROR_SUCCESS {
                let n = data.iter().position(|v| *v == 0).unwrap_or(data.len());
                let dir = PathBuf::from(String::from_utf16_lossy(&data[..n]).trim_matches('"'));
                if local_path(&dir) {
                    paths.push(dir.join("models"));
                }
            }
        }
    }
    paths
}
fn bundled_dirs() -> Vec<PathBuf> {
    let mut dirs = desktop_setting_paths("models");
    #[cfg(windows)]
    dirs.extend(registered_install_dirs());
    dirs.extend(desktop_roots().into_iter().map(|p| p.join("models")));
    if let Some(dir) = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(Path::to_owned))
    {
        dirs.push(dir.join("models"));
    }
    for key in ["ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"] {
        if let Some(p) = std::env::var_os(key).map(PathBuf::from) {
            dirs.push(p.join("MOMO-Canvas/models"));
            dirs.push(p.join("Programs/MOMO-Canvas/models"));
        }
    }
    dirs.retain(|p| local_path(p));
    dirs
}

pub(crate) async fn status_in(
    params: Value,
    writable: &Path,
    bundled: &[PathBuf],
) -> Result<Value, String> {
    #[derive(Deserialize)]
    struct Query {
        models: Vec<Model>,
    }
    let query: Query = serde_json::from_value(params).map_err(|_| "模型列表无效")?;
    let mut result = serde_json::Map::new();
    for model in query.models {
        if !valid_filename(&model.filename) || model.size == 0 || result.contains_key(&model.id) {
            return Err("模型文件名、大小或编号无效".into());
        }
        let target = writable.join(&model.filename);
        let bytes = install::file_size(&target).await?.unwrap_or(0);
        let mut path = None;
        let mut bundled_bytes = 0;
        for dir in bundled {
            if dir == writable {
                continue;
            }
            let p = dir.join(&model.filename);
            if install::file_size(&p).await? == Some(model.size) {
                bundled_bytes = model.size;
                path = Some(p);
                break;
            }
        }
        let downloaded = bytes == model.size;
        if downloaded {
            path = Some(target);
        }
        result.insert(
            model.id,
            json!({"downloaded":downloaded,"bytes":bytes,"bundled":bundled_bytes>0,
            "bundledBytes":bundled_bytes,"path":path}),
        );
    }
    Ok(Value::Object(result))
}

pub(crate) async fn installed_models() -> Result<Value, String> {
    let models: Vec<_> = CATALOG
        .iter()
        .map(|(id, filename, size, _)| json!({ "id":id, "filename":filename, "size":size }))
        .collect();
    status_in(
        json!({"models":models}),
        &appdata()?.join("MOMO/models"),
        &bundled_dirs(),
    )
    .await
}

fn model_url(raw: &str, origin: &Url, filename: &str) -> Result<Url, String> {
    let url = origin.join(raw).map_err(|_| "模型镜像地址无效")?;
    let nas =
        origin.origin() == url.origin() && url.path() == format!("/api/mirrors/models/{filename}");
    let mirror = url.scheme() == "https"
        && matches!(
            url.host_str(),
            Some(
                "huggingface.co"
                    | "hf-mirror.com"
                    | "modelscope.cn"
                    | "www.modelscope.cn"
                    | "gh-proxy.com"
                    | "ghfast.top"
                    | "github.com"
            )
        );
    if !(nas || mirror)
        || url.fragment().is_some()
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return Err("模型镜像地址不在允许范围内".into());
    }
    Ok(url)
}

async fn download(params: Value, origin: &str) -> Result<Value, String> {
    #[derive(Deserialize)]
    struct Download {
        #[serde(flatten)]
        model: Model,
        sha256: String,
        urls: Vec<String>,
    }
    let Download {
        model,
        sha256,
        urls,
    } = serde_json::from_value(params).map_err(|_| "模型下载参数无效")?;
    if !CATALOG.iter().any(|&(id, name, size, hash)| {
        id == model.id && name == model.filename && size == model.size && hash == sha256
    }) {
        return Err("模型与桥接器登记的文件不匹配，请检查版本".into());
    }
    if urls.is_empty() || urls.len() > 16 {
        return Err("模型镜像数量无效".into());
    }
    let origin = Url::parse(origin).map_err(|_| "网页来源无效")?;
    let urls = urls
        .iter()
        .filter_map(|s| model_url(s, &origin, &model.filename).ok())
        .collect::<Vec<_>>();
    if urls.is_empty() {
        return Err("没有允许的模型镜像地址".into());
    }
    let _guard = MODEL_WRITE.lock().await;
    let dir = write_dir().await?;
    let target = dir.join(&model.filename);
    let partial = dir.join(format!("{}.download", model.filename));
    let artifact = install::Artifact::model(model.size, sha256);
    let client = install::download_client(&Value::Null)?;
    let mut last = String::new();
    for url in urls {
        if !install::verified(&partial, &artifact).await? {
            if let Err(e) = install::fetch(&client, &url, &partial, &artifact).await {
                last = e;
                continue;
            }
            if !install::verified(&partial, &artifact).await? {
                fs::remove_file(&partial)
                    .await
                    .map_err(|_| "无法清理损坏的模型")?;
                last = "模型 SHA-256 校验失败".into();
                continue;
            }
        }
        fs::rename(&partial, &target)
            .await
            .map_err(|_| "模型原子替换失败，请检查文件占用")?;
        return Ok(json!({"path":target,"bytes":model.size}));
    }
    Err(format!("所有模型镜像下载失败：{last}"))
}

async fn add_gguf(files: &mut std::collections::BTreeMap<PathBuf, Value>, path: PathBuf) {
    if !path
        .extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("gguf"))
    {
        return;
    }
    let Ok(meta) = fs::symlink_metadata(&path).await else {
        return;
    };
    if meta.is_file() && !install::link(&meta) {
        files.insert(path.clone(), json!({"name":path.file_name().unwrap_or_default().to_string_lossy(),"path":path,"sizeBytes":meta.len()}));
    }
}
pub(crate) async fn llm_in(
    endpoint: &str,
    roots: Vec<PathBuf>,
    registered: Vec<PathBuf>,
) -> Result<Value, String> {
    let probe = async {
        let client = reqwest::Client::builder()
            .no_proxy()
            .redirect(reqwest::redirect::Policy::none())
            .timeout(Duration::from_millis(1500))
            .build()
            .ok()?;
        let mut response = client
            .get(endpoint)
            .send()
            .await
            .ok()?
            .error_for_status()
            .ok()?;
        let mut bytes = Vec::new();
        while let Some(chunk) = response.chunk().await.ok()? {
            if bytes.len() + chunk.len() > 4 * 1024 * 1024 {
                return None;
            }
            bytes.extend_from_slice(&chunk);
        }
        let tags: Value = serde_json::from_slice(&bytes).ok()?;
        Some(
            tags["models"]
                .as_array()?
                .iter()
                .filter_map(|v| v["name"].as_str().map(str::to_owned))
                .collect::<Vec<_>>(),
        )
    };
    let scan = async {
        let mut files = std::collections::BTreeMap::new();
        for root in roots {
            let Ok(mut entries) = fs::read_dir(root).await else {
                continue;
            };
            while let Some(entry) = entries
                .next_entry()
                .await
                .map_err(|_| "读取 GGUF 目录失败")?
            {
                add_gguf(&mut files, entry.path()).await;
            }
        }
        for path in registered {
            add_gguf(&mut files, path).await;
        }
        Ok::<_, String>(files.into_values().collect::<Vec<_>>())
    };
    let (models, files) = tokio::join!(probe, scan);
    Ok(
        json!({"ollamaOnline":models.is_some(),"ollamaModels":models.unwrap_or_default(),"ggufFiles":files?}),
    )
}

pub(crate) async fn detect_llm() -> Result<Value, String> {
    let mut dirs: Vec<_> = desktop_roots()
        .into_iter()
        .map(|p| p.join("gguf"))
        .collect();
    dirs.push(appdata()?.join("MOMO/gguf"));
    let mut registered = Vec::new();
    for root in desktop_roots() {
        let store = root.join("local-gguf-models.json");
        if !fs::symlink_metadata(&store)
            .await
            .is_ok_and(|m| m.is_file() && !install::link(&m) && m.len() <= 1024 * 1024)
        {
            continue;
        }
        let Some(data) = fs::read(store)
            .await
            .ok()
            .and_then(|bytes| serde_json::from_slice::<Value>(&bytes).ok())
        else {
            continue;
        };
        if let Some(entries) = data.get("v1").unwrap_or(&data)["models"].as_array() {
            registered.extend(
                entries
                    .iter()
                    .filter_map(|row| row["ggufPath"].as_str().map(PathBuf::from))
                    .filter(|p| local_path(p)),
            );
        }
    }
    llm_in("http://127.0.0.1:11434/api/tags", dirs, registered).await
}

pub(crate) async fn rpc(cmd: &str, params: Value, origin: &str) -> Result<Value, String> {
    match cmd {
        "local_models_status" => {
            status_in(params, &appdata()?.join("MOMO/models"), &bundled_dirs()).await
        }
        "local_model_download" => download(params, origin).await,
        "local_model_delete" => {
            let name = params["filename"]
                .as_str()
                .filter(|s| valid_filename(s))
                .ok_or("模型文件名无效")?;
            let _guard = MODEL_WRITE.lock().await;
            let path = write_dir().await?.join(name);
            if install::file_size(&path).await?.is_some() {
                fs::remove_file(path)
                    .await
                    .map_err(|_| "无法删除模型副本")?;
            }
            Ok(json!({"deleted":true}))
        }
        "local_llm_detect" => detect_llm().await,
        _ => Err("未知模型命令".into()),
    }
}

const CHUNK_BYTES: usize = 2 * 1024 * 1024;

// 每次只接收一个有界分块。网页持有的 NAS 会话凭证始终留在浏览器。
pub(crate) async fn receive(req: hyper::Request<hyper::body::Incoming>) -> crate::Reply {
    use http_body_util::{BodyExt, Limited};
    use hyper::StatusCode;

    let Some((id, action)) = req
        .uri()
        .path()
        .strip_prefix("/api/model-cache/")
        .and_then(|p| p.split_once('/'))
    else {
        return crate::failure(StatusCode::BAD_REQUEST, "模型缓存请求无效");
    };
    let Some(&(_, filename, size, hash)) = CATALOG.iter().find(|m| m.0 == id) else {
        return crate::failure(StatusCode::BAD_REQUEST, "模型未登记");
    };
    let offset = if action == "status" {
        None
    } else if let Ok(offset) = action.parse::<u64>() {
        Some(offset)
    } else {
        return crate::failure(StatusCode::BAD_REQUEST, "模型分块偏移无效");
    };
    let body = match tokio::time::timeout(
        Duration::from_secs(30),
        Limited::new(req.into_body(), CHUNK_BYTES).collect(),
    )
    .await
    {
        Ok(Ok(body)) => body.to_bytes(),
        _ => return crate::failure(StatusCode::BAD_REQUEST, "模型分块过大或传输中断"),
    };
    let _guard = MODEL_WRITE.lock().await;
    let result = async {
        let dir = write_dir().await?;
        staged_chunk(&dir, filename, size, hash, offset, &body).await
    }
    .await;
    match result {
        Ok(value) => crate::reply(StatusCode::OK, value),
        Err(message) => crate::failure(StatusCode::BAD_REQUEST, &message),
    }
}

pub(crate) async fn staged_chunk(
    dir: &Path,
    filename: &str,
    size: u64,
    hash: &str,
    offset: Option<u64>,
    body: &[u8],
) -> Result<Value, String> {
    use tokio::io::{AsyncSeekExt, AsyncWriteExt};
    let path = dir.join(format!("{filename}.download"));
    let mut length = install::file_size(&path).await?.unwrap_or(0);
    if let Some(offset) = offset {
        if offset != length
            || body.is_empty()
            || body.len() > CHUNK_BYTES
            || body.len() as u64 > size.saturating_sub(offset)
        {
            return Err("模型分块与当前断点不匹配".into());
        }
        let mut file = install::checked_file(&path, true).await?;
        if file
            .seek(std::io::SeekFrom::End(0))
            .await
            .map_err(|_| "无法定位模型断点")?
            != offset
        {
            return Err("模型断点已改变".into());
        }
        file.write_all(body).await.map_err(|_| "模型分块写入失败")?;
        file.sync_all().await.map_err(|_| "模型分块保存失败")?;
        length += body.len() as u64;
    } else if !body.is_empty() {
        return Err("断点查询不接受文件内容".into());
    }
    if length >= size {
        let artifact = install::Artifact::model(size, hash.to_owned());
        if !install::verified(&path, &artifact).await? {
            fs::remove_file(&path)
                .await
                .map_err(|_| "无法清理校验失败的模型")?;
            return Err("模型大小或 SHA-256 校验失败".into());
        }
        fs::rename(&path, dir.join(filename))
            .await
            .map_err(|_| "模型原子替换失败")?;
    }
    Ok(json!({"offset":length,"complete":length==size,"sha256": hash}))
}
