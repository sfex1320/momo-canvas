use super::{home, local_path};
use reqwest::{Client, StatusCode, Url};
use serde::Deserialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeMap,
    path::{Path, PathBuf},
    sync::Mutex,
    time::Duration,
};
use tokio::{
    fs::{self, File},
    io::{AsyncReadExt, AsyncSeekExt, AsyncWriteExt},
    sync::watch,
};

const MIRRORS: &str = include_str!("../../../../config/mirrors.default.json");
const LOCK: &str = include_str!("../../../../tools/vector-parts/runtime-lock.json");
#[derive(Default, Deserialize)]
#[serde(default, rename_all = "camelCase", deny_unknown_fields)]
struct Catalog {
    nas_mirror: Option<String>,
    components: BTreeMap<String, Artifact>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Artifact {
    destination: String,
    bytes: u64,
    sha256: String,
    // 本机管理员提供已锁定的实际文件地址；PyPI /simple/ 索引不是文件。
    #[serde(default)]
    urls: Vec<String>,
    #[serde(default)]
    mirror_paths: BTreeMap<String, String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Request {
    #[serde(alias = "id", alias = "component")]
    component_id: String,
    #[serde(default)]
    task_id: Option<String>,
    #[serde(default)]
    options: Options,
}

#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Options {
    nas_mirror_base_url: Option<String>,
}

static ACTIVE: Mutex<Option<(String, watch::Sender<bool>)>> = Mutex::new(None);
static PROGRESS: Mutex<Option<(String, Value)>> = Mutex::new(None);
tokio::task_local! { static TASK: String; }
pub(super) fn report(event: Value) {
    let _ = TASK.try_with(|task| {
        if let Ok(mut status) = PROGRESS.lock() {
            *status = Some((task.clone(), event));
        }
    });
}
pub fn progress(params: &Value) -> Result<Value, String> {
    let id = params["taskId"].as_str().ok_or("缺少任务编号")?;
    let status = PROGRESS.lock().map_err(|_| "安装状态不可用")?;
    Ok(status
        .as_ref()
        .filter(|(key, _)| key == id)
        .map_or(Value::Null, |(_, v)| v.clone()))
}
struct Lease;
impl Drop for Lease {
    fn drop(&mut self) {
        if let Ok(mut slot) = ACTIVE.lock() {
            if let Ok(mut status) = PROGRESS.lock() {
                *status = None;
            }
            *slot = None;
        }
    }
}

fn parse(value: Value) -> Result<String, String> {
    let Request { component_id, .. } =
        serde_json::from_value(value).map_err(|_| "只接受已登记的 componentId")?;
    if component_id.len() > 128 || !component_id.split('/').all(safe_name) {
        return Err("组件 ID 无效".into());
    }
    Ok(component_id)
}

pub fn cancel(value: Value) -> Result<Value, String> {
    let id = match value["taskId"].as_str() {
        Some(task) if safe_name(task) => task.to_owned(),
        _ => parse(value)?,
    };
    let active = ACTIVE.lock().map_err(|_| "安装状态不可用")?;
    let cancelled = active
        .as_ref()
        .is_some_and(|(current, tx)| current == &id && tx.send(true).is_ok());
    Ok(json!({"cancelled":cancelled,"componentId":id}))
}

pub(super) fn safe_name(s: &str) -> bool {
    let stem = s.split('.').next().unwrap_or("").to_ascii_uppercase();
    !s.is_empty()
        && s.len() <= 150
        && !s.starts_with('.')
        && !s.ends_with('.')
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b))
        && !["CON", "AUX", "NUL", "PRN"].contains(&stem.as_str())
        && !(stem.len() == 4
            && (stem.starts_with("COM") || stem.starts_with("LPT"))
            && stem.as_bytes()[3].is_ascii_digit())
}

fn artifact(id: &str, catalog: &mut Catalog, mirrors: &Value) -> Option<Artifact> {
    if let Some(custom) = catalog.components.remove(id) {
        return Some(custom);
    }
    let lock: Value = serde_json::from_str(LOCK).ok()?;
    if id == "uv-package" {
        let uv = &lock["uv"];
        return Some(Artifact {
            destination: "packages/uv.zip".into(),
            bytes: uv["size"].as_u64()?,
            sha256: uv["sha256"].as_str()?.into(),
            urls: mirrors["groups"]["githubRelease"]
                .as_array()?
                .iter()
                .filter_map(|m| Some(format!("{}{}", m["prefix"].as_str()?, uv["url"].as_str()?)))
                .collect(),
            mirror_paths: BTreeMap::new(),
        });
    }
    for model in lock["models"].as_array()? {
        let repo = model["repo"].as_str()?;
        let rev = model["revision"].as_str()?;
        let short = repo.split('/').next_back()?;
        for file in model["files"].as_array()? {
            let name = file["file"].as_str()?;
            if id != format!("{short}/{name}") {
                continue;
            }
            let mirror_paths = BTreeMap::from([
                (
                    "modelscope".into(),
                    format!("/models/{repo}/resolve/{rev}/{name}"),
                ),
                ("hf-mirror".into(), format!("/{repo}/resolve/{rev}/{name}")),
                (
                    "hf-official".into(),
                    format!("/{repo}/resolve/{rev}/{name}"),
                ),
            ]);
            return Some(Artifact {
                destination: format!("models/{short}/{name}"),
                bytes: file["size"].as_u64()?,
                sha256: file["sha256"].as_str()?.into(),
                urls: vec![],
                mirror_paths,
            });
        }
    }
    None
}

fn sources(
    id: &str,
    art: &Artifact,
    catalog: &Catalog,
    mirrors: &Value,
) -> Result<Vec<Url>, String> {
    let mut urls = Vec::new();
    if let Some(base) = &catalog.nas_mirror {
        urls.push(format!("{}/{id}", base.trim_end_matches('/')));
    }
    let mut order = Vec::new();
    for entries in mirrors["groups"]
        .as_object()
        .ok_or("镜像表无效")?
        .values()
        .filter_map(Value::as_array)
    {
        for entry in entries {
            let Some(key) = entry["id"].as_str() else {
                continue;
            };
            let Some(path) = art.mirror_paths.get(key) else {
                continue;
            };
            if let Some(base) = entry["url"].as_str() {
                // 组件表的路径相对于镜像源站。如 PyPI wheel 使用 /packages/...。
                if !path.starts_with('/') || path.starts_with("//") {
                    return Err("镜像文件路径无效".into());
                }
                let base = Url::parse(base).map_err(|_| "默认镜像无效")?;
                let target = base.join(path).map_err(|_| "镜像文件路径无效")?;
                if target.origin() != base.origin() {
                    return Err("镜像来源无效".into());
                }
                order.push((entry["priority"].as_u64().unwrap_or(90), target.to_string()));
            }
        }
    }
    order.sort_by_key(|(priority, _)| *priority);
    urls.extend(order.into_iter().map(|(_, url)| url));
    urls.extend(art.urls.iter().cloned());
    if urls.is_empty() {
        return Err("组件没有可下载的镜像".into());
    }
    urls.into_iter()
        .map(|raw| {
            let url = Url::parse(&raw).map_err(|_| "本机组件表中的地址无效")?;
            if !matches!(url.scheme(), "http" | "https")
                || !url.username().is_empty()
                || url.password().is_some()
                || url.fragment().is_some()
            {
                return Err("组件镜像地址无效".into());
            }
            Ok(url)
        })
        .collect()
}

pub(super) fn link(meta: &std::fs::Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        meta.file_attributes() & 0x400 != 0
    }
    #[cfg(not(windows))]
    {
        meta.file_type().is_symlink()
    }
}

pub(super) async fn child_dir(parent: &Path, name: &str) -> Result<PathBuf, String> {
    let path = parent.join(name);
    match fs::create_dir(&path).await {
        Ok(()) => {}
        Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {}
        Err(_) => return Err("无法创建本机安装目录".into()),
    }
    let m = fs::symlink_metadata(&path)
        .await
        .map_err(|_| "无法检查本机目录")?;
    if !m.is_dir() || link(&m) {
        return Err("安装目录不能是重解析点".into());
    }
    Ok(path)
}

pub(super) async fn file_size(path: &Path) -> Result<Option<u64>, String> {
    match fs::symlink_metadata(path).await {
        Ok(m) if m.is_file() && !link(&m) => Ok(Some(m.len())),
        Ok(_) => Err("目标不是普通文件".into()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(_) => Err("无法检查本机文件".into()),
    }
}

// 先取得普通文件句柄，检查硬链接数后才能截断或追加。Windows 禁止其他进程
// 在此句柄存活期间替换/重写文件，且以重解析点本身打开。
pub(super) async fn checked_file(path: &Path, writable: bool) -> Result<File, String> {
    let path = path.to_owned();
    let file = tokio::task::spawn_blocking(move || -> Result<std::fs::File, String> {
        let mut open = std::fs::OpenOptions::new();
        open.read(true).write(writable).create(writable);
        #[cfg(windows)]
        {
            use std::os::windows::fs::OpenOptionsExt;
            open.share_mode(1)
                .custom_flags(windows::Win32::Storage::FileSystem::FILE_FLAG_OPEN_REPARSE_POINT.0);
        }
        let f = open.open(path).map_err(|_| "无法打开组件文件")?;
        let m = f.metadata().map_err(|_| "无法检查组件句柄")?;
        if !m.is_file() || link(&m) {
            return Err("组件必须是普通文件".into());
        }
        #[cfg(windows)]
        {
            use std::os::windows::io::AsRawHandle;
            use windows::Win32::{
                Foundation::HANDLE,
                Storage::FileSystem::{GetFileInformationByHandle, BY_HANDLE_FILE_INFORMATION},
            };
            let mut info = BY_HANDLE_FILE_INFORMATION::default();
            unsafe { GetFileInformationByHandle(HANDLE(f.as_raw_handle()), &mut info) }
                .map_err(|_| "无法核对硬链接数")?;
            if info.nNumberOfLinks != 1 {
                return Err("组件文件禁止硬链接".into());
            }
        }
        #[cfg(unix)]
        {
            use std::os::unix::fs::MetadataExt;
            if m.nlink() != 1 {
                return Err("组件文件禁止硬链接".into());
            }
        }
        Ok(f)
    })
    .await
    .map_err(|_| "组件文件检查失败")??;
    Ok(File::from_std(file))
}

pub(super) async fn verified(path: &Path, art: &Artifact) -> Result<bool, String> {
    if file_size(path).await? != Some(art.bytes) {
        return Ok(false);
    }
    let mut f = checked_file(path, false).await?;
    let mut hash = Sha256::new();
    let mut buf = vec![0; 128 * 1024];
    loop {
        let n = f.read(&mut buf).await.map_err(|_| "组件读取失败")?;
        if n == 0 {
            break;
        }
        hash.update(&buf[..n]);
    }
    Ok(format!("{:x}", hash.finalize()).eq_ignore_ascii_case(&art.sha256))
}

pub(super) async fn fetch(
    client: &Client,
    url: &Url,
    part: &Path,
    art: &Artifact,
) -> Result<(), String> {
    let mut offset = file_size(part).await?.unwrap_or_default();
    if offset >= art.bytes {
        fs::remove_file(part)
            .await
            .map_err(|_| "无法重置不完整组件")?;
        offset = 0;
    }
    let mut req = client
        .get(url.clone())
        .header("accept-encoding", "identity");
    if offset > 0 {
        req = req.header("range", format!("bytes={offset}-"));
    }
    let mut r = req.send().await.map_err(|_| "镜像连接失败")?;
    if r.status() == StatusCode::PARTIAL_CONTENT {
        let want = format!("bytes {offset}-{}/{}", art.bytes - 1, art.bytes);
        if r.headers()
            .get("content-range")
            .and_then(|h| h.to_str().ok())
            != Some(want.as_str())
        {
            return Err("镜像返回的续传区间不匹配".into());
        }
    } else if r.status() == StatusCode::OK {
        offset = 0;
    } else {
        return Err(format!("镜像返回 HTTP {}", r.status().as_u16()));
    }
    if r.content_length().is_some_and(|n| n != art.bytes - offset) {
        return Err("镜像文件长度不匹配".into());
    }
    let mut f = checked_file(part, true).await?;
    if offset == 0 {
        f.set_len(0).await.map_err(|_| "无法重置暂存文件")?;
    } else if f
        .seek(std::io::SeekFrom::End(0))
        .await
        .map_err(|_| "无法定位断点")?
        != offset
    {
        return Err("暂存文件长度已改变".into());
    }
    let mut position = offset;
    let start = std::time::Instant::now();
    let mut update = start;
    let emit = |position: u64| {
        report(
            json!({"stage":"downloading","mirrorName":url.host_str(),"mirrorUrl":url.as_str(),"downloadedBytes":position,"totalBytes":art.bytes,"speedBps":((position - offset) as f64 / start.elapsed().as_secs_f64().max(0.001)) as u64}),
        )
    };
    emit(position);
    while let Some(chunk) = r.chunk().await.map_err(|_| "镜像传输中断")? {
        if chunk.len() as u64 > art.bytes - position {
            return Err("镜像文件超过登记大小".into());
        }
        f.write_all(&chunk).await.map_err(|_| "组件写盘失败")?;
        position += chunk.len() as u64;
        if update.elapsed() >= Duration::from_millis(200) || position == art.bytes {
            emit(position);
            update = std::time::Instant::now();
        }
    }
    f.sync_all().await.map_err(|_| "组件写盘失败")?;
    if position != art.bytes {
        return Err("镜像传输尚未完成".into());
    }
    Ok(())
}

impl Artifact {
    pub(super) fn model(bytes: u64, sha256: String) -> Self {
        Self {
            destination: String::new(),
            bytes,
            sha256,
            urls: Vec::new(),
            mirror_paths: BTreeMap::new(),
        }
    }
}

pub(super) fn download_client(policy: &Value) -> Result<Client, String> {
    Client::builder()
        .no_proxy()
        .connect_timeout(Duration::from_secs(
            policy["connectTimeoutSec"].as_u64().unwrap_or(12),
        ))
        .read_timeout(Duration::from_secs(
            policy["readTimeoutSec"].as_u64().unwrap_or(60),
        ))
        .redirect(reqwest::redirect::Policy::custom(|attempt| {
            let u = attempt.url();
            let same = attempt
                .previous()
                .last()
                .is_some_and(|prev| prev.origin() == u.origin());
            let cdn = u.host_str().is_some_and(|h| {
                [
                    "githubusercontent.com",
                    "github.com",
                    "hf.co",
                    "huggingface.co",
                    "modelscope.cn",
                ]
                .iter()
                .any(|end| h == *end || h.ends_with(&format!(".{end}")))
            });
            if attempt.previous().len() < 5
                && u.username().is_empty()
                && u.password().is_none()
                && (same || (u.scheme() == "https" && cdn))
            {
                attempt.follow()
            } else {
                attempt.stop()
            }
        }))
        .build()
        .map_err(|_| "下载器初始化失败".into())
}

async fn install(base: &Path, id: &str) -> Result<Value, String> {
    if !local_path(&base)
        || !fs::symlink_metadata(&base)
            .await
            .is_ok_and(|m| m.is_dir() && !link(&m))
    {
        return Err("本机配置目录不可用".into());
    }
    let mut catalog = match fs::read(base.join("components.json")).await {
        Ok(bytes) => {
            serde_json::from_slice::<Catalog>(&bytes).map_err(|_| "本机 components.json 无效")?
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Catalog::default(),
        Err(_) => return Err("无法读取本机组件表".into()),
    };
    let mirrors: Value = serde_json::from_str(MIRRORS).map_err(|_| "内置镜像表无效")?;
    let art = artifact(id, &mut catalog, &mirrors).ok_or("组件未登记")?;
    if art.bytes == 0
        || art.bytes > 128 * 1024u64.pow(3)
        || art.sha256.len() != 64
        || !art.sha256.bytes().all(|b| b.is_ascii_hexdigit())
        || !art.destination.split('/').all(safe_name)
    {
        return Err("组件需要有效目标、字节数和 SHA-256".into());
    }
    let targets = sources(id, &art, &catalog, &mirrors)?;
    let mut dir = child_dir(&base, "runtimes").await?;
    let mut names = art.destination.split('/').collect::<Vec<_>>();
    let name = names.pop().unwrap();
    for segment in names {
        dir = child_dir(&dir, segment).await?
    }
    let dest = dir.join(name);
    let result = |reused| json!({"componentId":id,"installed":true,"reused":reused,"bytes":art.bytes,"sha256":art.sha256,"path":dest});
    if verified(&dest, &art).await? {
        return Ok(result(true));
    }
    let stage = child_dir(&base, "downloads").await?;
    let part = stage.join(format!("{}.download", art.sha256.to_ascii_lowercase()));
    let policy = &mirrors["downloadPolicy"];
    let client = download_client(policy)?;
    let mut last = "没有可用的镜像".to_owned();
    let mut complete = verified(&part, &art).await?;
    if !complete {
        'sources: for url in targets {
            for _ in 0..=policy["maxRetriesPerMirror"].as_u64().unwrap_or(1).min(2) {
                match fetch(&client, &url, &part, &art).await {
                    Ok(()) if verified(&part, &art).await? => {
                        complete = true;
                        break 'sources;
                    }
                    Ok(()) => {
                        fs::remove_file(&part)
                            .await
                            .map_err(|_| "无法移除校验失败的组件")?;
                        last = "SHA-256 校验失败".into();
                    }
                    Err(e) => {
                        last = e;
                    }
                }
            }
        }
    }
    if !complete {
        return Err(format!("所有组件镜像均未成功：{last}"));
    }
    fs::rename(&part, &dest)
        .await
        .map_err(|_| "组件原子替换失败，请检查目标文件占用")?;
    Ok(result(false))
}

pub async fn run(value: Value, origin: &str) -> Result<Value, String> {
    let id = parse(value.clone())?;
    let request: Request = serde_json::from_value(value).map_err(|_| "安装请求无效")?;
    let task = request.task_id.unwrap_or_else(|| id.clone());
    if !safe_name(&task) {
        return Err("任务编号无效".into());
    }
    let (tx, mut rx) = watch::channel(false);
    {
        let mut slot = ACTIVE.lock().map_err(|_| "安装状态不可用")?;
        if slot.is_some() {
            return Err("另一个组件正在安装".into());
        }
        *slot = Some((task.clone(), tx));
    }
    let _lease = Lease;
    let base = home()?;
    let op = async {
        if super::engine::known(&id) {
            super::engine::run(
                &base,
                &id,
                request.options.nas_mirror_base_url.as_deref(),
                origin,
            )
            .await
        } else {
            install(&base, &id).await
        }
    };
    TASK.scope(task, async {tokio::select! {biased; _=rx.changed()=>Err("组件下载已取消，可继续断点续传".into()), result=op=>result}}).await
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn restrictive_request() {
        for v in [
            json!({"componentId":"../bad"}),
            json!({"componentId":"C:"}),
            json!({"componentId":"NUL.dat"}),
            json!({"componentId":"ok","url":"https://example.org"}),
        ] {
            assert!(parse(v).is_err());
        }
    }
    #[test]
    fn pinned_catalog_sources() {
        let m = serde_json::from_str(MIRRORS).unwrap();
        let mut cat = Catalog {
            nas_mirror: Some("http://127.0.0.1:14300/api/mirrors".into()),
            ..Default::default()
        };
        let id = "grounding-dino-base/model.safetensors";
        let a = artifact(id, &mut cat, &m).unwrap();
        let urls = sources(id, &a, &cat, &m).unwrap();
        assert_eq!(urls[0].path(), format!("/api/mirrors/{id}"));
        assert!(urls.iter().any(|u| u.host_str() == Some("hf-mirror.com")));
        assert_eq!(a.bytes, 933400872);
    }
    #[tokio::test]
    async fn real_mirror_resume_hash_fallback_and_reuse() {
        use tokio::io::{AsyncBufReadExt, BufReader};
        use tokio::net::TcpListener;
        let server = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
        let addr = server.local_addr().unwrap();
        let responder = tokio::spawn(async move {
            let mut observed = Vec::new();
            for _ in 0..7 {
                let (mut conn, _) = server.accept().await.unwrap();
                let mut reader = BufReader::new(&mut conn);
                let mut request = String::new();
                loop {
                    let mut line = String::new();
                    reader.read_line(&mut line).await.unwrap();
                    if line.trim().is_empty() {
                        break;
                    }
                    request.push_str(&line.to_ascii_lowercase());
                }
                let resume = request.contains("range: bytes=2-");
                let good = request.starts_with("get /good ");
                observed.push((resume, good));
                let data = if good {
                    "hello"
                } else if resume {
                    "llx"
                } else {
                    "hellx"
                };
                let status = if resume {
                    "206 Partial Content\r\nContent-Range: bytes 2-4/5"
                } else {
                    "200 OK"
                };
                let reply = format!(
                    "HTTP/1.1 {status}\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{data}",
                    data.len()
                );
                conn.write_all(reply.as_bytes()).await.unwrap();
            }
            observed
        });
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path();
        let digest = format!("{:x}", Sha256::digest(b"hello"));
        let stage = child_dir(root, "downloads").await.unwrap();
        fs::write(stage.join(format!("{digest}.download")), b"he")
            .await
            .unwrap();
        let good = format!("http://{addr}/good");
        let bad = format!("http://{addr}/bad");
        let mut catalog = json!({"components":{"demo":{"destination":"demo.bin","bytes":5,"sha256":digest,"urls":[bad,good]}}});
        let manifest = root.join("components.json");
        fs::write(&manifest, catalog.to_string()).await.unwrap();
        assert_eq!(install(root, "demo").await.unwrap()["reused"], false);
        assert_eq!(
            fs::read(root.join("runtimes/demo.bin")).await.unwrap(),
            b"hello"
        );
        assert_eq!(install(root, "demo").await.unwrap()["reused"], true);
        // 坏镜像绝不能替换前一份已安装的有效组件。
        catalog["components"]["demo"]["sha256"] = json!(format!("{:x}", Sha256::digest(b"world")));
        catalog["components"]["demo"]["urls"] = json!([bad]);
        fs::write(&manifest, catalog.to_string()).await.unwrap();
        assert!(install(root, "demo").await.unwrap_err().contains("SHA-256"));
        assert_eq!(
            fs::read(root.join("runtimes/demo.bin")).await.unwrap(),
            b"hello"
        );
        let requests = responder.await.unwrap();
        assert_eq!(requests[0], (true, false));
        assert_eq!(requests[3], (false, true));
    }
    #[tokio::test]
    async fn partial_hardlink_cannot_modify_other_file() {
        let temp = tempfile::tempdir().unwrap();
        let file = temp.path().join("user.dat");
        let part = temp.path().join("anything.download");
        fs::write(&file, b"protected").await.unwrap();
        fs::hard_link(&file, &part).await.unwrap();
        assert!(checked_file(&part, true)
            .await
            .unwrap_err()
            .contains("硬链接"));
        assert_eq!(fs::read(&file).await.unwrap(), b"protected");
    }
}
