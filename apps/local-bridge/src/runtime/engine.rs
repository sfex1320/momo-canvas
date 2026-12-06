use super::{home, install, models};
use http_body_util::{BodyExt, Limited};
use hyper::{body::Incoming, Request, StatusCode};
use reqwest::{Client, Url};
use serde_json::{json, Value};
use std::{
    collections::BTreeMap,
    path::{Path, PathBuf},
    sync::OnceLock,
    time::Duration,
};
use tokio::{fs, sync::Mutex};

const CATALOG: &str = include_str!("../../../../config/runtime-components.json");
const MIRRORS: &str = include_str!("../../../../config/mirrors.default.json");

#[derive(Clone)]
struct Package {
    path: String,
    official: String,
    mirrors: Vec<String>,
    size: u64,
    sha256: String,
}

pub fn known(id: &str) -> bool {
    matches!(id, "gpuUpscale" | "pythonCore" | "mediaTools" | "comfyCore")
}

fn packages() -> &'static Mutex<BTreeMap<String, Package>> {
    static CACHE: OnceLock<Mutex<BTreeMap<String, Package>>> = OnceLock::new();
    CACHE.get_or_init(Default::default)
}

async fn metadata(url: &str) -> Result<Value, String> {
    let mut response = Client::builder()
        .timeout(Duration::from_secs(15))
        .redirect(reqwest::redirect::Policy::none())
        .user_agent("MOMO-local-bridge")
        .build()
        .map_err(|_| "无法创建校验客户端")?
        .get(url)
        .send()
        .await
        .map_err(|_| "无法连接官方发布元数据，请检查网络后重试")?
        .error_for_status()
        .map_err(|e| {
            format!(
                "官方发布校验暂不可用（{}）",
                e.status().map_or(0, |v| v.as_u16())
            )
        })?;
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| "官方发布校验读取中断")? {
        if bytes.len() + chunk.len() > 4 * 1024 * 1024 {
            return Err("发布元数据过大".into());
        }
        bytes.extend(chunk);
    }
    serde_json::from_slice(&bytes).map_err(|_| "官方发布元数据无效".into())
}

async fn resolve(id: &str, size_hints: &Value) -> Result<Package, String> {
    if !known(id) {
        return Err("未登记的引擎".into());
    }
    let mut cache = packages().lock().await;
    if let Some(p) = cache.get(id) {
        return Ok(p.clone());
    }
    let catalog: Value = serde_json::from_str(CATALOG).map_err(|_| "内置运行清单无效")?;
    let entry = catalog["components"]
        .as_array()
        .and_then(|a| {
            a.iter()
                .find(|v| v["engineId"] == id && v["id"] != "uv-win-x64")
        })
        .ok_or("组件未登记")?;
    let mut p = Package {
        path: entry["relativePath"].as_str().ok_or("组件路径无效")?.into(),
        official: entry["officialUrl"].as_str().ok_or("组件来源无效")?.into(),
        mirrors: Vec::new(),
        size: entry["size"].as_u64().unwrap_or(0),
        sha256: entry["sha256"].as_str().unwrap_or("").into(),
    };
    if id == "comfyCore" {
        // 预热清单中的源码缺少 Python 和运行依赖，使用对应版本完整便携发行包。
        let (name, hash) = if super::gpu_vendor() == "amd" {
            (
                "ComfyUI_windows_portable_amd.7z",
                "fc72f6b4c09314cc072bd89fb20006018d80985e371563e209051bd1c448d0b8",
            )
        } else {
            (
                "ComfyUI_windows_portable_nvidia.7z",
                "3bb5a3ca6772cff3dc1dd7137826db560d686aa7915ec57d3faf2b77f50241cb",
            )
        };
        p.sha256 = hash.into();
        p.path = format!("comfy/{name}");
        p.official =
            format!("https://github.com/Comfy-Org/ComfyUI/releases/download/v0.3.76/{name}");
    }
    if id == "pythonCore" {
        // Python 官方 windows-3.13.11.json 发行清单。
        p.sha256 = "73a9e5629ebbb91877be94b80b51139b2bbd39f83360b9b2f8a745627919e070".into();
    }
    // 管理员预热的独立校验清单也可用于离线环境。网页不能传入可执行包的摘要。
    let manifest = home()?.join("manifest.json");
    if fs::metadata(&manifest)
        .await
        .is_ok_and(|m| m.is_file() && m.len() <= 4 << 20)
    {
        let doc: Value = serde_json::from_slice(
            &fs::read(manifest)
                .await
                .map_err(|_| "无法读取本机预热清单")?,
        )
        .map_err(|_| "本机预热清单无效")?;
        if let Some(row) = doc["files"]
            .as_array()
            .and_then(|rows| rows.iter().find(|r| r["path"] == p.path))
        {
            let hash = row["sha256"].as_str().ok_or("预热摘要缺失")?;
            let size = row["size"].as_u64().ok_or("预热大小缺失")?;
            if (p.sha256.len() == 64 && p.sha256 != hash) || (p.size > 0 && p.size != size) {
                return Err("预热清单与发行校验不一致".into());
            }
            p.size = size;
            p.sha256 = hash.into();
        }
    }
    if p.size == 0 {
        p.size = size_hints
            .get(&p.path)
            .and_then(Value::as_u64)
            .unwrap_or_default();
    }
    if p.size == 0 {
        let release = if id == "mediaTools" {
            "GyanD/codexffmpeg/releases/tags/8.0.1"
        } else {
            "Comfy-Org/ComfyUI/releases/tags/v0.3.76"
        };
        let doc = metadata(&format!("https://api.github.com/repos/{release}"))
            .await
            .map_err(|err| format!("缺少发行包大小：{err}"))?;
        let name = p.official.rsplit('/').next().unwrap_or("");
        let asset = doc["assets"]
            .as_array()
            .and_then(|a| a.iter().find(|v| v["name"] == name))
            .ok_or("缺少发行包大小：官方发布页未返回所需 Windows 包")?;
        p.size = asset["size"].as_u64().ok_or("缺少发行包大小")?;
    }
    if p.size == 0
        || p.size
            > if id == "comfyCore" {
                12 * 1024u64.pow(3)
            } else {
                128 * 1024u64.pow(2)
            }
        || p.sha256.len() != 64
        || !p.sha256.bytes().all(|c| c.is_ascii_hexdigit())
    {
        return Err("组件大小或摘要无效".into());
    }
    if let Some(urls) = entry["domesticUrls"].as_array() {
        p.mirrors
            .extend(urls.iter().filter_map(Value::as_str).map(str::to_owned));
    } else {
        let cfg: Value = serde_json::from_str(MIRRORS).map_err(|_| "镜像表无效")?;
        if let Some(rows) = cfg["groups"]["githubRelease"].as_array() {
            p.mirrors.extend(
                rows.iter()
                    .filter_map(|r| r["prefix"].as_str())
                    .filter(|s| !s.is_empty())
                    .map(|s| format!("{s}{}", p.official)),
            );
        }
    }
    cache.insert(id.to_owned(), p.clone());
    Ok(p)
}

pub async fn prepare(params: &Value) -> Result<Value, String> {
    let p = resolve(
        params["componentId"].as_str().ok_or("缺少引擎编号")?,
        &params["sizeHints"],
    )
    .await?;
    Ok(json!({"relativePath":p.path,"size":p.size,"sha256":p.sha256}))
}

static CACHE_WRITE: Mutex<()> = Mutex::const_new(());

pub async fn receive(req: Request<Incoming>) -> crate::Reply {
    let result = async {
        let (id, part) = req
            .uri()
            .path()
            .strip_prefix("/api/runtime-cache/")
            .and_then(|s| s.split_once('/'))
            .ok_or("归档路径无效")?;
        let p = packages()
            .lock()
            .await
            .get(id)
            .cloned()
            .ok_or("请先读取本次安装的校验信息")?;
        let offset = if part == "status" {
            None
        } else {
            Some(part.parse::<u64>().map_err(|_| "断点无效")?)
        };
        let body = tokio::time::timeout(
            Duration::from_secs(30),
            Limited::new(req.into_body(), 1024 * 1024).collect(),
        )
        .await
        .map_err(|_| "分块传输超时")?
        .map_err(|_| "分块过大或中断")?
        .to_bytes();
        let _guard = CACHE_WRITE.lock().await;
        let dir = install::child_dir(&home()?, "downloads").await?;
        cache_chunk(&dir, &p, offset, &body).await
    }
    .await;
    match result {
        Ok(v) => crate::reply(StatusCode::OK, v),
        Err(e) => crate::failure(StatusCode::BAD_REQUEST, &e),
    }
}

async fn cache_chunk(
    dir: &Path,
    p: &Package,
    offset: Option<u64>,
    body: &[u8],
) -> Result<Value, String> {
    let archive = dir.join(&p.sha256);
    if offset.is_none() && body.is_empty() && install::file_size(&archive).await?.is_some() {
        if install::verified(
            &archive,
            &install::Artifact::model(p.size, p.sha256.clone()),
        )
        .await?
        {
            return Ok(json!({"offset":p.size,"complete":true}));
        }
        fs::remove_file(&archive)
            .await
            .map_err(|_| "无法清理损坏的归档缓存")?;
    }
    models::staged_chunk(dir, &p.sha256, p.size, &p.sha256, offset, body).await
}

pub async fn run(base: &Path, id: &str, nas: Option<&str>, origin: &str) -> Result<Value, String> {
    let p = resolve(id, &Value::Null).await?;
    let art = install::Artifact::model(p.size, p.sha256.clone());
    let cache = install::child_dir(base, "downloads").await?;
    let archive = cache.join(&p.sha256);
    let _guard = CACHE_WRITE.lock().await;
    if !install::verified(&archive, &art).await? {
        let mut sources = Vec::new();
        if let Some(nas) = nas {
            let url = Url::parse(nas).map_err(|_| "NAS 镜像无效")?;
            if url.origin().ascii_serialization() == origin
                && url.path().trim_end_matches('/') == "/api/mirrors"
                && url.query().is_none()
                && url.fragment().is_none()
                && url.username().is_empty()
                && url.password().is_none()
            {
                sources.push(format!("{}/{}", nas.trim_end_matches('/'), p.path));
            }
        }
        sources.extend(p.mirrors.iter().cloned());
        sources.push(p.official.clone());
        let client = install::download_client(&Value::Null)?;
        let part = cache.join(format!("{}.download", p.sha256));
        let mut reason = "下载未完成".to_owned();
        for raw in sources {
            let url = Url::parse(&raw).map_err(|_| "镜像地址无效")?;
            if let Err(e) = install::fetch(&client, &url, &part, &art).await {
                reason = e;
                continue;
            }
            if install::verified(&part, &art).await? {
                fs::rename(&part, &archive)
                    .await
                    .map_err(|_| "归档替换失败")?;
                reason.clear();
                break;
            }
            fs::remove_file(&part)
                .await
                .map_err(|_| "无法移除校验失败的暂存文件")?;
            reason = "SHA-256 校验失败".into();
        }
        if !reason.is_empty() {
            // NAS 同名旧包可能报出不同的大小，下一次重新核对发布信息。
            packages().lock().await.remove(id);
            return Err(format!("所有组件镜像均未成功：{reason}"));
        }
    }
    install::report(
        json!({"stage":"installing","totalBytes":p.size,"downloadedBytes":p.size,"message":"校验通过，正在安装"}),
    );
    if id == "gpuUpscale" {
        let app = std::env::var_os("APPDATA")
            .map(PathBuf::from)
            .filter(|v| super::local_path(v))
            .ok_or("缺少 APPDATA")?;
        let dir = install::child_dir(&install::child_dir(&app, "MOMO").await?, "models").await?;
        let file = p.path.strip_prefix("models/").ok_or("模型目录无效")?;
        // 暂存于模型目录内，使最终替换即便跨卷也保持原子性。
        let temp = tempfile::NamedTempFile::new_in(&dir)
            .map_err(|_| "无法暂存模型")?
            .into_temp_path();
        fs::copy(&archive, &temp)
            .await
            .map_err(|_| "无法保存模型")?;
        temp.persist(dir.join(file)).map_err(|_| "无法替换模型")?;
    } else {
        unpack(base, id, &archive).await?;
    }
    Ok(json!({"installed":true,"componentId":id,"bytes":p.size,"sha256":p.sha256}))
}

async fn unpack(base: &Path, id: &str, archive: &Path) -> Result<(), String> {
    let runtimes = install::child_dir(base, "runtimes").await?;
    let (name, entries): (&str, &[&str]) = match id {
        "comfyCore" => (
            "comfy-portable",
            &["ComfyUI/main.py", "python_embeded/python.exe"],
        ),
        "pythonCore" => ("python", &["python.exe"]),
        "mediaTools" => ("ffmpeg", &["bin/ffmpeg.exe", "bin/ffprobe.exe"]),
        _ => return Err("未知引擎类型".into()),
    };
    let dest = runtimes.join(name);
    let complete = |dir: &Path| {
        entries.iter().all(|entry| {
            std::fs::symlink_metadata(dir.join(entry))
                .is_ok_and(|m| m.is_file() && !install::link(&m) && m.len() > 0)
        })
    };
    if let Ok(m) = fs::symlink_metadata(&dest).await {
        if m.is_dir() && !install::link(&m) && complete(&dest) {
            return Ok(());
        }
        return Err("托管目录已有不完整安装，请检查后重试".into());
    }
    let staging = tempfile::tempdir_in(&runtimes).map_err(|_| "无法创建解包目录")?;
    let system = std::env::var_os("SystemRoot")
        .map(PathBuf::from)
        .ok_or("缺少 Windows 系统目录")?;
    let mut cmd = tokio::process::Command::new(system.join("System32/tar.exe"));
    cmd.args(["-xf"])
        .arg(archive)
        .arg("-C")
        .arg(staging.path())
        .kill_on_drop(true);
    #[cfg(windows)]
    cmd.creation_flags(windows_sys::Win32::System::Threading::CREATE_NO_WINDOW);
    if !cmd
        .status()
        .await
        .map_err(|_| "无法启动 Windows 内置 tar 解包器")?
        .success()
    {
        return Err("引擎归档解包失败，请检查磁盘空间及 Windows tar 的格式支持".into());
    }
    let mut roots = vec![staging.path().to_owned()];
    let mut children = fs::read_dir(staging.path())
        .await
        .map_err(|_| "无法读取解包目录")?;
    while let Some(entry) = children
        .next_entry()
        .await
        .map_err(|_| "无法读取解包目录")?
    {
        if entry.file_type().await.is_ok_and(|m| m.is_dir()) {
            roots.push(entry.path());
        }
    }
    let root = roots
        .into_iter()
        .find(|p| complete(p))
        .ok_or("引擎包中缺少预期入口或依赖")?;
    fs::rename(root, dest)
        .await
        .map_err(|_| "发布解包后的引擎目录失败")?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use sha2::{Digest, Sha256};

    #[tokio::test]
    async fn archive_cache_resumes_and_checks_known_hash_before_publication() {
        let dir = tempfile::tempdir().unwrap();
        let p = Package {
            path: "test".into(),
            official: String::new(),
            mirrors: vec![],
            size: 5,
            sha256: hex::encode(Sha256::digest(b"hello")),
        };
        assert_eq!(
            cache_chunk(dir.path(), &p, None, b"").await.unwrap()["offset"],
            0
        );
        cache_chunk(dir.path(), &p, Some(0), b"he").await.unwrap();
        assert!(cache_chunk(dir.path(), &p, Some(0), b"hi").await.is_err());
        assert_eq!(
            cache_chunk(dir.path(), &p, None, b"").await.unwrap()["offset"],
            2
        );
        assert!(cache_chunk(dir.path(), &p, Some(2), b"bad").await.is_err());
        assert!(!dir.path().join(&p.sha256).exists());
        assert_eq!(
            cache_chunk(dir.path(), &p, Some(0), b"hello")
                .await
                .unwrap()["complete"],
            true
        );
        assert_eq!(
            cache_chunk(dir.path(), &p, None, b"").await.unwrap()["complete"],
            true
        );
        fs::write(dir.path().join(&p.sha256), b"wrong")
            .await
            .unwrap();
        assert_eq!(
            cache_chunk(dir.path(), &p, None, b"").await.unwrap()["offset"],
            0
        );
    }

    #[cfg(windows)]
    #[tokio::test]
    async fn checked_zip_publishes_complete_toolset_and_reuses_existing_installation() {
        let base = tempfile::tempdir().unwrap();
        let source = base.path().join("fixture");
        fs::create_dir_all(source.join("package/bin"))
            .await
            .unwrap();
        fs::write(source.join("package/bin/ffmpeg.exe"), b"ffmpeg")
            .await
            .unwrap();
        let zip = base.path().join("media.zip");
        let tar = PathBuf::from(std::env::var_os("SystemRoot").unwrap()).join("System32/tar.exe");
        let create = || {
            std::process::Command::new(&tar)
                .args(["-caf"])
                .arg(&zip)
                .arg("-C")
                .arg(&source)
                .arg("package")
                .status()
                .unwrap()
                .success()
        };
        assert!(create());
        assert!(unpack(base.path(), "mediaTools", &zip).await.is_err());
        let dest = base.path().join("runtimes/ffmpeg");
        assert!(!dest.exists());
        fs::write(source.join("package/bin/ffprobe.exe"), b"ffprobe")
            .await
            .unwrap();
        assert!(create());
        unpack(base.path(), "mediaTools", &zip).await.unwrap();
        assert_eq!(
            fs::read(dest.join("bin/ffprobe.exe")).await.unwrap(),
            b"ffprobe"
        );
        fs::remove_file(zip).await.unwrap();
        unpack(base.path(), "mediaTools", &base.path().join("unused"))
            .await
            .unwrap();
        fs::remove_file(dest.join("bin/ffprobe.exe")).await.unwrap();
        assert!(
            unpack(base.path(), "mediaTools", &base.path().join("unused"))
                .await
                .is_err()
        );
        assert_eq!(
            fs::read(dest.join("bin/ffmpeg.exe")).await.unwrap(),
            b"ffmpeg"
        );
    }
}
