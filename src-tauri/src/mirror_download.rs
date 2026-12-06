//! 本机运行组件共用的镜像解析、可取消下载与校验安装。
use reqwest::{header, Client, Url};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    fs::{self, File, OpenOptions},
    future::Future,
    io::{self, Read, Write},
    path::{Component, Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, LazyLock, Mutex,
    },
    time::{Duration, Instant},
};
use tauri::{ipc::Channel, AppHandle, Manager};

type Result<T> = std::result::Result<T, String>;
const DEFAULTS: &str = include_str!("../../config/mirrors.default.json");
const MODELS: &str = include_str!("../../scripts/production-models.json");
const MODEL: &str = "4xLocalSRPhoto_PULSE-64x8.onnx";

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Mirror {
    name: String,
    url: String,
}

/// 每个自定义镜像条目指向完整文件；NAS 使用保留目录层级的相对路径。
#[derive(Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Artifact {
    relative_path: String,
    official_url: String,
    #[serde(default)]
    mirrors: Vec<Mirror>,
    expected_size: Option<u64>,
    expected_sha256: Option<String>,
}

#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallOptions {
    nas_mirror_base_url: Option<String>,
    #[serde(default)]
    mirrors: Vec<Mirror>,
    #[serde(default)]
    files: Vec<Artifact>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MirrorDownloadEvent {
    stage: &'static str,
    mirror_name: String,
    mirror_url: String,
    downloaded_bytes: u64,
    total_bytes: Option<u64>,
    speed_bps: u64,
    message: &'static str,
}

fn checked_relative(raw: &str) -> Result<PathBuf> {
    let mut path = PathBuf::new();
    for name in raw.replace('\\', "/").split('/') {
        let stem = name.split('.').next().unwrap_or("").to_ascii_uppercase();
        let device = matches!(
            stem.as_str(),
            "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$"
        ) || ["COM", "LPT"].iter().any(|p| {
            stem.strip_prefix(p)
                .is_some_and(|n| n.len() == 1 && n.as_bytes()[0].is_ascii_digit())
        });
        if name.is_empty()
            || name == "."
            || name == ".."
            || name.ends_with([' ', '.'])
            || name
                .chars()
                .any(|c| c.is_control() || "<>:\"|?*%#".contains(c))
            || device
        {
            return Err("组件清单含无效的相对路径".into());
        }
        path.push(name);
    }
    Ok(path)
}

fn local(path: &Path) -> Result<()> {
    if !path.is_absolute() || path.components().any(|c| matches!(c, Component::ParentDir)) {
        return Err("运行组件只接受本机绝对路径".into());
    }
    #[cfg(windows)]
    {
        use std::path::Prefix;
        let mut parts = path.components();
        if !matches!(parts.next(), Some(Component::Prefix(p)) if matches!(p.kind(), Prefix::Disk(_) | Prefix::VerbatimDisk(_)))
            || !matches!(parts.next(), Some(Component::RootDir))
        {
            return Err("运行组件目录不能位于网络或设备路径".into());
        }
        let raw = path.to_string_lossy();
        let disk_path = raw.strip_prefix(r"\\?\").unwrap_or(&raw);
        if crate::comfy_sync::comfy_sync_path_kind(disk_path.to_owned()) == "mapped_drive" {
            return Err("运行组件目录不能位于映射网络盘".into());
        }
    }
    Ok(())
}

// 在已解析的托管根内逐层建目录，允许指回根内的祖先 junction。
fn managed(root: &Path, relative: &Path) -> Result<PathBuf> {
    local(root)?;
    fs::create_dir_all(root).map_err(|_| "无法创建运行组件根目录")?;
    let base = fs::canonicalize(root).map_err(|_| "无法解析运行组件根目录")?;
    local(&base)?;
    let mut directory = base.clone();
    for part in relative.parent().ok_or("组件文件名无效")?.components() {
        let Component::Normal(name) = part else {
            return Err("组件目录无效".into());
        };
        let next = directory.join(name);
        match fs::create_dir(&next) {
            Err(e) if e.kind() != io::ErrorKind::AlreadyExists => {
                return Err("无法创建组件目录".into())
            }
            _ => {}
        }
        directory = fs::canonicalize(next).map_err(|_| "无法解析组件目录")?;
        if !directory.starts_with(&base) {
            return Err("组件路径超出托管目录".into());
        }
    }
    Ok(directory.join(relative.file_name().ok_or("组件文件名无效")?))
}

fn file_size(path: &Path) -> Result<Option<u64>> {
    match fs::symlink_metadata(path) {
        Ok(m) => {
            #[cfg(windows)]
            {
                use std::os::windows::fs::MetadataExt;
                if m.file_attributes() & 0x400 != 0 {
                    return Err("目标文件不能是重解析点".into());
                }
            }
            if !m.is_file() {
                return Err("下载目标不是普通文件".into());
            }
            Ok(Some(m.len()))
        }
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(_) => Err("无法读取下载目标".into()),
    }
}

fn http(raw: &str) -> Result<Url> {
    Url::parse(raw)
        .ok()
        .filter(|u| {
            matches!(u.scheme(), "http" | "https")
                && u.host().is_some()
                && u.username().is_empty()
                && u.password().is_none()
                && u.fragment().is_none()
        })
        .ok_or("镜像地址格式错误".into())
}

fn candidates(file: &Artifact, nas: Option<&str>, extra: &[Mirror]) -> Result<Vec<Mirror>> {
    let config: serde_json::Value =
        serde_json::from_str(DEFAULTS).map_err(|_| "内置镜像配置损坏")?;
    let official = http(&file.official_url)?;
    let mut list = Vec::new();
    let mut add = |name: &str, raw: String| -> Result<()> {
        let url = http(&raw)?.to_string();
        if !list.iter().any(|m: &Mirror| m.url == url) {
            list.push(Mirror {
                name: name.into(),
                url,
            });
        }
        Ok(())
    };
    if let Some(base) = nas {
        checked_relative(&file.relative_path)?;
        add(
            "NAS 优先镜像",
            format!(
                "{}/{}",
                base.trim_end_matches('/'),
                file.relative_path.replace('\\', "/")
            ),
        )?;
    }
    for m in extra.iter().chain(&file.mirrors) {
        add(&m.name, m.url.clone())?;
    }
    let host = official.host_str().unwrap_or("");
    let group = match host {
        "github.com" => "githubRelease",
        "files.pythonhosted.org" => "pypi",
        "huggingface.co" => "huggingface",
        _ => "",
    };
    if let Some(rows) = config["groups"][group].as_array() {
        for row in rows.iter().filter(|r| r["region"] == "cn") {
            let base = row["url"].as_str().unwrap_or("").trim_end_matches('/');
            let remote = match group {
                "githubRelease" => format!(
                    "{}{}",
                    row["prefix"].as_str().ok_or("加速镜像缺少前缀")?,
                    official
                ),
                "pypi" => format!("{}{}", base.trim_end_matches("/simple"), official.path()),
                "huggingface" if row["id"] == "modelscope" => {
                    let Some((repo, revision_file)) = official
                        .path()
                        .trim_start_matches('/')
                        .split_once("/resolve/")
                    else {
                        continue;
                    };
                    let Some((revision, path)) = revision_file.split_once('/') else {
                        continue;
                    };
                    format!("{base}/models/{repo}/resolve/{revision}/{path}")
                }
                _ => format!("{base}{}", official.path()),
            };
            add(row["name"].as_str().unwrap_or("国内镜像"), remote)?;
        }
    }
    add("官方源", official.to_string())?;
    Ok(list)
}

struct Entry {
    key: String,
    cancelled: Arc<AtomicBool>,
}
static TASKS: LazyLock<Mutex<HashMap<String, Entry>>> = LazyLock::new(Default::default);
static CLOSING: AtomicBool = AtomicBool::new(false);
struct Guard {
    id: String,
    cancelled: Arc<AtomicBool>,
}
impl Guard {
    fn register(id: String, target: &Path) -> Result<Self> {
        let key = target.to_string_lossy().replace('\\', "/").to_lowercase();
        let mut tasks = TASKS.lock().map_err(|_| "下载登记失败")?;
        if CLOSING.load(Ordering::Acquire) {
            return Err("应用正在退出".into());
        }
        if id.trim().is_empty() || tasks.contains_key(&id) || tasks.values().any(|v| v.key == key) {
            return Err("下载任务编号或目标正在使用".into());
        }
        let cancelled = Arc::new(AtomicBool::new(false));
        tasks.insert(
            id.clone(),
            Entry {
                key,
                cancelled: cancelled.clone(),
            },
        );
        Ok(Self { id, cancelled })
    }
}
impl Drop for Guard {
    fn drop(&mut self) {
        if let Ok(mut tasks) = TASKS.lock() {
            tasks.remove(&self.id);
        }
    }
}
#[tauri::command]
pub fn runtime_mirror_cancel(task_id: String) -> bool {
    TASKS.lock().ok().is_some_and(|t| {
        t.get(&task_id).is_some_and(|v| {
            v.cancelled.store(true, Ordering::Release);
            true
        })
    })
}
pub fn cancel_all() {
    CLOSING.store(true, Ordering::Release);
    if let Ok(tasks) = TASKS.lock() {
        for v in tasks.values() {
            v.cancelled.store(true, Ordering::Release);
        }
    }
}
fn active(cancel: &AtomicBool) -> Result<()> {
    if cancel.load(Ordering::Acquire) {
        Err("下载已取消".into())
    } else {
        Ok(())
    }
}
async fn interruptible<T>(future: impl Future<Output = T>, cancel: &AtomicBool) -> Result<T> {
    let mut pending = std::pin::pin!(future);
    loop {
        active(cancel)?;
        if let Ok(value) = tokio::time::timeout(Duration::from_millis(100), pending.as_mut()).await
        {
            return Ok(value);
        }
    }
}

fn validate(file: &Artifact) -> Result<()> {
    let config: serde_json::Value =
        serde_json::from_str(DEFAULTS).map_err(|_| "内置下载策略损坏")?;
    if config["downloadPolicy"]["requireSha256"]
        .as_bool()
        .unwrap_or(true)
        && file.expected_sha256.is_none()
    {
        return Err("下载清单缺少可信的 SHA-256 摘要，无法校验文件".into());
    }
    if file
        .expected_sha256
        .as_ref()
        .is_some_and(|s| s.len() != 64 || !s.bytes().all(|b| b.is_ascii_hexdigit()))
    {
        return Err("清单中的 SHA-256 无效".into());
    }
    Ok(())
}

fn verified(path: &Path, file: &Artifact, cancel: &AtomicBool) -> Result<bool> {
    let Some(size) = file_size(path)? else {
        return Ok(false);
    };
    if file.expected_size.is_some_and(|expected| size != expected) || size == 0 {
        return Ok(false);
    }
    let Some(expected) = &file.expected_sha256 else {
        return Ok(true);
    };
    let mut digest = Sha256::new();
    let mut reader = File::open(path).map_err(|_| "无法读取待校验文件")?;
    let mut buf = [0u8; 65536];
    loop {
        active(cancel)?;
        let n = reader.read(&mut buf).map_err(|_| "读取文件校验摘要失败")?;
        if n == 0 {
            break;
        }
        digest.update(&buf[..n]);
    }
    Ok(format!("{:x}", digest.finalize()).eq_ignore_ascii_case(expected))
}
fn suffix(path: &Path, ext: &str) -> PathBuf {
    let mut s = path.as_os_str().to_owned();
    s.push(ext);
    s.into()
}
fn remaining(response: &reqwest::Response, offset: u64) -> Option<u64> {
    let range = response
        .headers()
        .get(header::CONTENT_RANGE)?
        .to_str()
        .ok()?
        .strip_prefix("bytes ")?;
    let (span, total) = range.split_once('/')?;
    let (first, last) = span.split_once('-')?;
    let (first, last, total) = (
        first.parse::<u64>().ok()?,
        last.parse::<u64>().ok()?,
        total.parse::<u64>().ok()?,
    );
    (first == offset
        && first <= last
        && last.checked_add(1) == Some(total)
        && response.content_length().is_none_or(|n| n == total - first))
    .then_some(total)
}

async fn transfer(
    file: &Artifact,
    target: &Path,
    mirrors: &[Mirror],
    cancel: &AtomicBool,
    emit: &(impl Fn(MirrorDownloadEvent) + Sync),
) -> Result<()> {
    validate(file)?;
    let partial = suffix(target, ".download");
    let client = Client::builder()
        .connect_timeout(Duration::from_secs(12))
        .read_timeout(Duration::from_secs(60))
        .build()
        .map_err(|_| "无法初始化下载连接")?;
    let existing = file_size(target)?;
    if existing.is_some()
        && (file.expected_sha256.is_some() || file.expected_size.is_some())
        && verified(target, file, cancel)?
    {
        return Ok(());
    }
    for mirror in mirrors {
        let start = Instant::now();
        active(cancel)?;
        let progress = |stage, message, downloaded, total, received| {
            let mut shown = http(&mirror.url).expect("候选地址已经校验");
            shown.set_query(None);
            emit(MirrorDownloadEvent {
                stage,
                message,
                mirror_name: mirror.name.clone(),
                mirror_url: shown.to_string(),
                downloaded_bytes: downloaded,
                total_bytes: total,
                speed_bps: (received as f64 / start.elapsed().as_secs_f64().max(0.01)) as u64,
            })
        };
        let mut offset = file_size(&partial)?.unwrap_or(0);
        if offset > 0
            && file.expected_sha256.is_some()
            && file.expected_size == Some(offset)
            && verified(&partial, file, cancel)?
        {
            active(cancel)?;
            fs::rename(&partial, target).map_err(|_| "校验通过，但保存文件失败")?;
            progress("complete", "文件校验完成", offset, Some(offset), 0);
            return Ok(());
        }
        progress("connecting", "正在连接镜像", offset, file.expected_size, 0);
        let request = |offset| {
            let mut req = client
                .get(&mirror.url)
                .header(header::ACCEPT_ENCODING, "identity");
            if offset > 0 {
                req = req.header(header::RANGE, format!("bytes={offset}-"))
            }
            req.send()
        };
        let mut result = interruptible(request(offset), cancel).await?;
        if offset > 0 && result.as_ref().is_ok_and(|r| r.status().as_u16() == 416) {
            offset = 0;
            result = interruptible(request(0), cancel).await?;
        }
        let mut response = match result {
            Ok(r) if r.status() == 200 || r.status() == 206 => r,
            _ => {
                progress(
                    "switching",
                    "镜像连接失败，正在切换",
                    offset,
                    file.expected_size,
                    0,
                );
                continue;
            }
        };
        let total = if response.status() == 206 {
            let Some(total) = remaining(&response, offset) else {
                progress(
                    "switching",
                    "镜像返回的续传范围有误",
                    offset,
                    file.expected_size,
                    0,
                );
                continue;
            };
            Some(total)
        } else {
            offset = 0;
            response.content_length()
        };
        let mut output = OpenOptions::new()
            .write(true)
            .create(true)
            .append(offset > 0)
            .truncate(offset == 0)
            .open(&partial)
            .map_err(|_| "无法写入下载临时文件")?;
        let mut count = offset;
        let mut last = Instant::now();
        let mut disconnected = false;
        loop {
            match interruptible(response.chunk(), cancel).await? {
                Ok(Some(bytes)) => {
                    count = count
                        .checked_add(bytes.len() as u64)
                        .ok_or("下载文件过大")?;
                    if file.expected_size.is_some_and(|s| count > s) {
                        break;
                    }
                    output
                        .write_all(&bytes)
                        .map_err(|_| "写入下载文件失败，请检查剩余空间")?;
                    if last.elapsed() >= Duration::from_millis(120) {
                        progress("downloading", "正在下载", count, total, count - offset);
                        last = Instant::now();
                    }
                }
                Ok(None) => break,
                Err(_) => {
                    disconnected = true;
                    break;
                }
            }
        }
        if disconnected {
            progress(
                "switching",
                "镜像传输中断，正在切换",
                count,
                total,
                count - offset,
            );
            continue;
        }
        output.sync_all().map_err(|_| "下载文件写盘失败")?;
        drop(output);
        progress("verifying", "正在校验文件", count, total, count - offset);
        if total.is_some_and(|s| s != count)
            || file.expected_size.is_some_and(|s| s != count)
            || !verified(&partial, file, cancel)?
        {
            fs::remove_file(&partial).map_err(|_| "文件校验失败，清理损坏临时文件失败")?;
            return Err("下载文件大小或 SHA-256 校验失败，已清理损坏的临时文件".into());
        }
        active(cancel)?;
        fs::rename(&partial, target).map_err(|_| "校验通过，但原子保存文件失败")?;
        progress("complete", "文件校验完成", count, total, count - offset);
        return Ok(());
    }
    Err("所有镜像均未能完成下载，请检查网络或更换镜像".into())
}

#[tauri::command]
pub async fn runtime_mirror_download(
    app: AppHandle,
    task_id: String,
    options: Artifact,
    nas_mirror_base_url: Option<String>,
    on_event: Channel<MirrorDownloadEvent>,
) -> Result<String> {
    let base = app
        .path()
        .app_data_dir()
        .map_err(|_| "无法取得应用数据目录")?;
    let rel = checked_relative(&options.relative_path)?;
    if rel
        .to_string_lossy()
        .to_ascii_lowercase()
        .ends_with(".download")
    {
        return Err("文件名不能使用下载临时后缀".into());
    }
    let path = managed(&base, &Path::new("runtimes/downloads").join(rel))?;
    let guard = Guard::register(task_id, &path)?;
    let list = candidates(&options, nas_mirror_base_url.as_deref(), &[])?;
    transfer(&options, &path, &list, &guard.cancelled, &|e| {
        let _ = on_event.send(e);
    })
    .await?;
    Ok(path.to_string_lossy().into_owned())
}

fn model_file() -> Result<Artifact> {
    let manifest: serde_json::Value =
        serde_json::from_str(MODELS).map_err(|_| "内置模型清单损坏")?;
    let model = manifest["models"]
        .as_array()
        .and_then(|rows| rows.iter().find(|r| r["fileName"] == MODEL))
        .ok_or("内置模型未登记")?;
    Ok(Artifact {
        relative_path: format!("models/{MODEL}"),
        official_url: model["urls"][0].as_str().ok_or("内置模型缺少来源")?.into(),
        expected_size: Some(model["size"].as_u64().ok_or("内置模型缺少字节数")?),
        expected_sha256: Some(model["sha256"].as_str().ok_or("内置模型缺少摘要")?.into()),
        ..Default::default()
    })
}

fn python_files() -> [Artifact; 2] {
    // 固定发行文件，摘要分别来自 PyPI 发行文件详情与 python.org 对应版本下载页。
    let wheel = "uv-0.13.4-py3-none-win_amd64.whl";
    let python_path = "3.13.15/python-3.13.15-embed-amd64.zip";
    [
        Artifact {
            relative_path: format!("python/{wheel}"),
            official_url: format!("https://files.pythonhosted.org/packages/2f/b9/b526eab6c72eacc705a58378f6850fde046b28c86fed01bd42da61367c6b/{wheel}"),
            expected_size: Some(15_331_833),
            expected_sha256: Some("b2ff80397273fff0e02c20eacae6882834c811827d6fc08f658db156fe754386".into()),
            ..Default::default()
        },
        Artifact {
            relative_path: "python/python-3.13.15-embed-amd64.zip".into(),
            official_url: format!("https://www.python.org/ftp/python/{python_path}"),
            expected_size: Some(11_009_825),
            mirrors: vec![Mirror {
                name: "华为云 Python 发行镜像".into(),
                url: format!("https://repo.huaweicloud.com/python/{python_path}"),
            }],
            expected_sha256: Some("d1f04d990aee1253d8569e8e5104e30fa9f5fa830899f14843448872d936a2cf".into()),
            ..Default::default()
        },
    ]
}

// 仅处理固定摘要的官方归档。逐文件比对、临时落盘，将 python.exe 最后发布。
// 所有写入名称由校验后的归档派生，wheel 只提取 uv.exe。
fn deploy_python(base: &Path, archives: &[PathBuf], cancel: &AtomicBool) -> Result<()> {
    for (i, source) in archives.iter().enumerate() {
        let mut archive =
            zip::ZipArchive::new(File::open(source).map_err(|_| "无法打开 Python 安装包")?)
                .map_err(|_| "Python 安装包格式错误")?;
        let mut files = Vec::new();
        for (idx, name) in archive.file_names().enumerate() {
            if i == 0 {
                if name.ends_with(".data/scripts/uv.exe") {
                    files.push((idx, "uv.exe".to_string()))
                }
            } else if !name.ends_with('/') {
                let rel = checked_relative(name)?;
                if rel.components().count() != 1 {
                    return Err("Python 安装包目录结构意外".into());
                }
                files.push((idx, name.to_owned()));
            }
        }
        let required = if i == 0 { "uv.exe" } else { "python.exe" };
        if !files.iter().any(|(_, n)| n == required) {
            return Err("安装包缺少所需的可执行文件".into());
        }
        files.sort_by_key(|(_, name)| name == required);
        for (index, name) in files {
            active(cancel)?;
            let mut entry = archive
                .by_index(index)
                .map_err(|_| "无法读取 Python 安装包条目")?;
            let path = managed(base, &Path::new("runtimes/python").join(name))?;
            if entry.size() > 256 * 1024 * 1024 {
                return Err("Python 安装文件超出预期大小".into());
            }
            let mut bytes = Vec::new();
            entry
                .read_to_end(&mut bytes)
                .map_err(|_| "无法解压 Python 安装文件")?;
            let trusted = Artifact {
                expected_size: Some(bytes.len() as u64),
                expected_sha256: Some(format!("{:x}", Sha256::digest(&bytes))),
                ..Default::default()
            };
            if verified(&path, &trusted, cancel)? {
                continue;
            }
            let tmp = suffix(&path, ".installing");
            file_size(&tmp)?;
            let mut output = File::create(&tmp).map_err(|_| "无法创建安装临时文件")?;
            output
                .write_all(&bytes)
                .and_then(|_| output.sync_all())
                .map_err(|_| "写入 Python 安装文件失败")?;
            drop(output);
            active(cancel)?;
            fs::rename(tmp, path).map_err(|_| "Python 安装文件被占用，请结束使用后重试")?;
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn runtime_install_component(
    app: AppHandle,
    task_id: String,
    component_id: String,
    options: Option<InstallOptions>,
    on_event: Channel<MirrorDownloadEvent>,
) -> Result<String> {
    let options = options.unwrap_or_default();
    let base = app
        .path()
        .app_data_dir()
        .map_err(|_| "无法取得应用数据目录")?;
    local(&base)?;
    let folder = match component_id.as_str() {
        "gpuUpscale" => "models",
        "pythonCore" => "runtimes/python",
        "comfyCore" => "runtimes/comfyui",
        "mediaTools" => "runtimes/media",
        _ => return Err("未知的本地运行组件".into()),
    };
    let guard = Guard::register(task_id, &base.join(folder))?;
    let python = component_id == "pythonCore";
    let files = match component_id.as_str() {
        "gpuUpscale" => vec![model_file()?],
        "pythonCore" => {
            if !cfg!(all(windows, target_arch = "x86_64")) {
                return Err("当前绿色 Python 安装包适用于 Windows x64".into());
            }
            python_files().to_vec()
        }
        _ if options.files.is_empty() => {
            return Err("尚未提供此组件的下载清单，请配置文件地址、相对安装位置及 SHA-256".into())
        }
        _ => options.files.clone(),
    };
    let mut archives = Vec::new();
    for file in &files {
        let relative = checked_relative(&file.relative_path)?;
        if file.expected_sha256.is_none() {
            return Err("运行组件清单必须带 SHA-256 摘要".into());
        }
        let target = if python {
            Path::new("runtimes/archives").join(relative)
        } else if component_id == "gpuUpscale" {
            relative
        } else {
            Path::new(folder).join(relative)
        };
        let path = managed(&base, &target)?;
        if component_id == "gpuUpscale" {
            if let Ok(resources) = app.path().resource_dir() {
                let bundled = resources.join(&target);
                if verified(&bundled, file, &guard.cancelled)? {
                    return Ok(bundled.to_string_lossy().into_owned());
                }
            }
        }
        let list = candidates(
            file,
            options.nas_mirror_base_url.as_deref(),
            &options.mirrors,
        )?;
        transfer(file, &path, &list, &guard.cancelled, &|e| {
            let _ = on_event.send(e);
        })
        .await?;
        archives.push(path);
    }
    if python {
        let root = base.clone();
        let flag = guard.cancelled.clone();
        tauri::async_runtime::spawn_blocking(move || deploy_python(&root, &archives, &flag))
            .await
            .map_err(|_| "Python 部署任务中断")??;
    }
    Ok(base.join(folder).to_string_lossy().into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        io::{BufRead, BufReader},
        net::TcpListener,
        sync::atomic::AtomicUsize,
    };

    fn server(reply: &'static str) -> (Mirror, std::thread::JoinHandle<String>) {
        let socket = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/file", socket.local_addr().unwrap());
        let thread = std::thread::spawn(move || {
            socket.set_nonblocking(true).unwrap();
            let deadline = Instant::now() + Duration::from_secs(10);
            let mut stream = loop {
                match socket.accept() {
                    Ok((s, _)) => break s,
                    Err(e)
                        if e.kind() == io::ErrorKind::WouldBlock && Instant::now() < deadline =>
                    {
                        std::thread::sleep(Duration::from_millis(5))
                    }
                    Err(e) => panic!("回环测试服务未收到请求: {e}"),
                }
            };
            stream
                .set_read_timeout(Some(Duration::from_secs(2)))
                .unwrap();
            let mut headers = String::new();
            let mut reader = BufReader::new(&stream);
            loop {
                let mut line = String::new();
                if reader.read_line(&mut line).unwrap() == 0 || line == "\r\n" {
                    break;
                }
                headers.push_str(&line);
            }
            stream.write_all(reply.as_bytes()).unwrap();
            headers.to_lowercase()
        });
        (
            Mirror {
                name: "本机测试".into(),
                url,
            },
            thread,
        )
    }
    struct Fixture {
        dir: PathBuf,
        path: PathBuf,
        file: Artifact,
    }
    impl Fixture {
        fn new() -> Self {
            static SERIAL: AtomicUsize = AtomicUsize::new(0);
            let dir = std::env::temp_dir().join(format!(
                "momo-mirror-{}-{}",
                std::process::id(),
                SERIAL.fetch_add(1, Ordering::Relaxed)
            ));
            fs::create_dir(&dir).unwrap();
            let path = dir.join("target.bin");
            let file = Artifact {
                expected_size: Some(6),
                expected_sha256: Some(format!("{:x}", Sha256::digest(b"abcdef"))),
                ..Default::default()
            };
            Self { dir, path, file }
        }
        fn run(&self, mirrors: &[Mirror], emit: impl Fn(MirrorDownloadEvent) + Sync) -> Result<()> {
            tokio::runtime::Builder::new_current_thread()
                .enable_all()
                .build()
                .unwrap()
                .block_on(transfer(
                    &self.file,
                    &self.path,
                    mirrors,
                    &AtomicBool::new(false),
                    &emit,
                ))
        }
    }
    impl Drop for Fixture {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.dir);
        }
    }
    const OK: &str = "HTTP/1.1 200 OK\r\nContent-Length: 6\r\nConnection: close\r\n\r\nabcdef";
    #[test]
    fn falls_back_from_500() {
        let f = Fixture::new();
        let (first, a) =
            server("HTTP/1.1 500 Error\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
        let (second, b) = server(OK);
        let switched = AtomicBool::new(false);
        f.run(&[first, second], |e| {
            if e.stage == "switching" {
                switched.store(true, Ordering::Release)
            }
        })
        .unwrap();
        a.join().unwrap();
        b.join().unwrap();
        assert!(switched.load(Ordering::Acquire));
        assert_eq!(fs::read(&f.path).unwrap(), b"abcdef");
    }
    #[test]
    fn resumes_at_exact_range() {
        let f = Fixture::new();
        fs::write(suffix(&f.path, ".download"), b"abc").unwrap();
        let (mirror,h)=server("HTTP/1.1 206 Partial Content\r\nContent-Length: 3\r\nContent-Range: bytes 3-5/6\r\nConnection: close\r\n\r\ndef");
        f.run(&[mirror], |_| {}).unwrap();
        assert!(h.join().unwrap().contains("range: bytes=3-"));
        assert_eq!(fs::read(&f.path).unwrap(), b"abcdef");
    }
    #[test]
    fn server_ignoring_range_restarts() {
        let f = Fixture::new();
        fs::write(suffix(&f.path, ".download"), b"abc").unwrap();
        let (mirror, h) = server(OK);
        f.run(&[mirror], |_| {}).unwrap();
        assert!(h.join().unwrap().contains("range: bytes=3-"));
        assert_eq!(fs::read(&f.path).unwrap(), b"abcdef");
    }
    #[test]
    fn bad_digest_preserves_target_and_removes_partial() {
        let mut f = Fixture::new();
        f.file.expected_sha256 = Some("0".repeat(64));
        fs::write(&f.path, b"original").unwrap();
        let (mirror, h) = server(OK);
        assert!(f.run(&[mirror], |_| {}).unwrap_err().contains("SHA-256"));
        h.join().unwrap();
        assert!(!suffix(&f.path, ".download").exists());
        assert_eq!(fs::read(&f.path).unwrap(), b"original");
    }
    #[test]
    fn nas_overrides_and_official_are_ordered() {
        let f = model_file().unwrap();
        let extra = Mirror {
            name: "本机覆盖".into(),
            url: "http://127.0.0.1/file".into(),
        };
        let list = candidates(&f, Some("http://127.0.0.1/nas"), &[extra]).unwrap();
        assert!(list[0].url.ends_with(&f.relative_path));
        assert_eq!(list[1].name, "本机覆盖");
        assert_eq!(list.last().unwrap().url, f.official_url);
        assert!(list.len() >= 5);
    }

    #[test]
    fn cancellation_is_scoped_and_prevents_late_publication() {
        let a = Fixture::new();
        let b = Fixture::new();
        let first = Guard::register("mirror-cancel-first".into(), &a.path).unwrap();
        let second = Guard::register("mirror-cancel-second".into(), &b.path).unwrap();
        assert!(Guard::register("mirror-other-id".into(), &a.path).is_err());
        let (mirror, thread) = server(OK);
        let result = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap()
            .block_on(transfer(
                &a.file,
                &a.path,
                &[mirror],
                &first.cancelled,
                &|event| {
                    if event.stage == "verifying" {
                        assert!(runtime_mirror_cancel(first.id.clone()));
                    }
                },
            ));
        assert!(result.unwrap_err().contains("取消"));
        thread.join().unwrap();
        assert!(!a.path.exists());
        assert!(suffix(&a.path, ".download").is_file());
        assert!(!second.cancelled.load(Ordering::Acquire));
    }

    #[test]
    fn rejects_missing_digest_before_writing() {
        let mut f = Fixture::new();
        f.file.expected_sha256 = None;
        assert!(f.run(&[], |_| {}).unwrap_err().contains("SHA-256"));
        assert!(!f.path.exists());
        assert!(!suffix(&f.path, ".download").exists());
    }
}
