use bytes::Bytes;
use futures_util::{stream, Stream, StreamExt};
use reqwest::{Client, Url};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    convert::Infallible,
    net::IpAddr,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
use tokio::{fs::File, io::AsyncWriteExt, net::lookup_host, sync::watch};
use tokio_util::io::ReaderStream;

type ApiError = (u16, &'static str);
const MAX_BYTES: u64 = 32 << 30;
const MAX_RUNNING: usize = 4;
const MAX_TASKS: usize = 256;
const RETENTION: Duration = Duration::from_secs(3600);

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Task {
    task_id: String,
    command: String,
    #[serde(default)]
    params: Value,
    download_url: String,
    upload_url: String,
    expected_sha256: Option<String>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Progress {
    task_id: String,
    stage: &'static str,
    bytes: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    total: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    asset_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
    #[serde(skip)]
    updated: Option<Instant>,
}

impl Progress {
    fn terminal(&self) -> bool {
        matches!(self.stage, "complete" | "error")
    }
}

type History = Vec<Progress>;
type Publisher = watch::Sender<History>;

fn publish(
    tx: &Publisher,
    stage: &'static str,
    bytes: u64,
    total: Option<u64>,
    result: Option<Result<String, String>>,
) {
    tx.send_modify(|history| {
        let mut item = history.last().expect("任务始终包含初始事件").clone();
        if item.stage == stage {
            history.pop();
        }
        item.stage = stage;
        item.bytes = bytes;
        item.total = total;
        item.updated = Some(Instant::now());
        match result {
            Some(Ok(id)) => item.asset_id = Some(id),
            Some(Err(msg)) => item.error = Some(msg),
            None => {}
        }
        history.push(item);
    });
}

#[derive(Clone)]
pub struct TransferService {
    origins: Arc<Vec<String>>,
    tasks: Arc<Mutex<HashMap<String, Publisher>>>,
}

impl TransferService {
    pub fn new(origins: Vec<String>) -> Self {
        Self {
            origins: Arc::new(origins),
            tasks: Default::default(),
        }
    }

    fn validate_url(&self, raw: &str) -> Result<Url, ApiError> {
        let invalid = (400, "直传地址必须属于配置中的 NAS 来源");
        let url = Url::parse(raw).map_err(|_| invalid)?;
        if !matches!(url.scheme(), "http" | "https")
            || url.host().is_none()
            || !url.username().is_empty()
            || url.password().is_some()
            || url.fragment().is_some()
            || !self.origins.contains(&url.origin().ascii_serialization())
        {
            return Err(invalid);
        }
        Ok(url)
    }

    pub fn run(&self, value: Value) -> Result<Value, ApiError> {
        let task: Task = serde_json::from_value(value).map_err(|_| (400, "直传任务参数无效"))?;
        if task.task_id.is_empty()
            || task.task_id.len() > 96
            || !task
                .task_id
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"-_".contains(&b))
        {
            return Err((400, "任务编号仅支持字母、数字、连字符和下划线"));
        }
        validate_processor(&task)?;
        if task
            .expected_sha256
            .as_ref()
            .is_some_and(|s| s.len() != 64 || !s.bytes().all(|b| b.is_ascii_hexdigit()))
        {
            return Err((400, "预期 SHA-256 格式无效"));
        }
        let download = self.validate_url(&task.download_url)?;
        let upload = self.validate_url(&task.upload_url)?;
        let id = task.task_id.clone();
        let (tx, _) = watch::channel(vec![Progress {
            task_id: id.clone(),
            stage: "queued",
            bytes: 0,
            total: None,
            asset_id: None,
            error: None,
            updated: Some(Instant::now()),
        }]);
        {
            let mut tasks = self.tasks.lock().unwrap();
            tasks.retain(|_, tx| {
                let history = tx.borrow();
                let last = history.last().unwrap();
                !last.terminal() || last.updated.unwrap().elapsed() < RETENTION
            });
            if tasks.contains_key(&id) {
                return Err((409, "此任务编号已存在"));
            }
            if tasks
                .values()
                .filter(|tx| !tx.borrow().last().unwrap().terminal())
                .count()
                >= MAX_RUNNING
            {
                return Err((429, "直传任务已达并发上限"));
            }
            if tasks.len() >= MAX_TASKS {
                let oldest = tasks
                    .iter()
                    .filter_map(|(key, tx)| {
                        let history = tx.borrow();
                        let last = history.last().unwrap();
                        last.terminal()
                            .then(|| (last.updated.unwrap(), key.clone()))
                    })
                    .min();
                if let Some((_, key)) = oldest {
                    tasks.remove(&key);
                }
            }
            tasks.insert(id.clone(), tx.clone());
        }
        tokio::spawn(async move {
            let outcome = tokio::time::timeout(
                Duration::from_secs(3600),
                execute(task, download, upload, &tx),
            )
            .await;
            match outcome.unwrap_or_else(|_| Err("直传任务超过一小时".into())) {
                Ok((asset, size)) => publish(&tx, "complete", size, Some(size), Some(Ok(asset))),
                Err(error) => publish(&tx, "error", 0, None, Some(Err(error))),
            }
        });
        Ok(json!({ "taskId": id }))
    }

    pub fn events(
        &self,
        id: &str,
    ) -> Result<impl Stream<Item = Result<Bytes, Infallible>> + Send + 'static, ApiError> {
        let rx = self
            .tasks
            .lock()
            .unwrap()
            .get(id)
            .ok_or((404, "找不到直传任务"))?
            .subscribe();
        // 每个阶段仅保留最新快照；重新连接能收到全部阶段和终态，不堆积慢客户端消息。
        Ok(stream::unfold(
            (rx, 0usize, None),
            |(mut rx, mut cursor, mut seen)| async move {
                loop {
                    let next = {
                        let history = rx.borrow_and_update();
                        if cursor < history.len() && seen != history[cursor].updated {
                            Some(history[cursor].clone())
                        } else if cursor + 1 < history.len() {
                            cursor += 1;
                            Some(history[cursor].clone())
                        } else if history[cursor].terminal() {
                            return None;
                        } else {
                            None
                        }
                    };
                    if let Some(item) = next {
                        seen = item.updated;
                        let name = if item.terminal() {
                            item.stage
                        } else {
                            "progress"
                        };
                        let data = serde_json::to_string(&item).expect("进度仅包含 JSON 标量");
                        let frame = Bytes::from(format!("event: {name}\ndata: {data}\n\n"));
                        return Some((Ok(frame), (rx, cursor, seen)));
                    }
                    match tokio::time::timeout(Duration::from_secs(15), rx.changed()).await {
                        Ok(Ok(())) => continue,
                        Ok(Err(_)) => return None,
                        Err(_) => {
                            return Some((
                                Ok(Bytes::from_static(b": heartbeat\n\n")),
                                (rx, cursor, seen),
                            ))
                        }
                    }
                }
            },
        ))
    }
}

// 准入与处理都由同一枚举驱动。新增 momo-core 处理器时在这里声明输入约束。
#[derive(Clone, Copy)]
enum Processor {
    PassthroughVerify,
    ImageCopy,
    Image,
    Media,
}

fn validate_processor(task: &Task) -> Result<Processor, ApiError> {
    let processor = match task.command.as_str() {
        "passthrough_verify" => Processor::PassthroughVerify,
        "image_copy" => Processor::ImageCopy,
        "local_upscale" | "local_denoise" | "vectorize_image" => Processor::Image,
        "media_probe" | "media_transcode" => Processor::Media,
        _ => return Err((400, "本机尚未注册此处理器")),
    };
    if !task.params.is_null() && !task.params.is_object() {
        return Err((400, "处理器参数须为对象"));
    }
    if matches!(
        processor,
        Processor::PassthroughVerify | Processor::ImageCopy
    ) && task.params.as_object().is_some_and(|p| !p.is_empty())
    {
        return Err((400, "此处理器无需额外参数"));
    }
    match processor {
        Processor::Image => crate::processor_image::validate(&task.command, &task.params),
        Processor::Media => crate::processor_media::validate(&task.command, &task.params),
        _ => Ok(()),
    }
    .map_err(|error| (400, error))?;
    Ok(processor)
}
fn allowed_ip(ip: IpAddr, explicit_loopback: bool) -> bool {
    match ip {
        IpAddr::V4(v) => {
            (!v.is_loopback() || explicit_loopback)
                && !v.is_unspecified()
                && !v.is_multicast()
                && !v.is_link_local()
                && !v.is_broadcast()
                && v.octets()[0] != 0
        }
        IpAddr::V6(v) => {
            if let Some(v4) = v.to_ipv4_mapped() {
                return allowed_ip(IpAddr::V4(v4), explicit_loopback);
            }
            (!v.is_loopback() || explicit_loopback)
                && !v.is_unspecified()
                && !v.is_multicast()
                && !v.is_unicast_link_local()
        }
    }
}

async fn pinned_client(url: &Url) -> Result<Client, &'static str> {
    let host = url
        .host_str()
        .ok_or("直传地址无主机名")?
        .trim_matches(['[', ']']);
    let port = url.port_or_known_default().ok_or("直传地址无端口")?;
    let literal = host.parse::<IpAddr>().ok();
    let loopback =
        host.eq_ignore_ascii_case("localhost") || literal.is_some_and(|ip| ip.is_loopback());
    let addrs: Vec<_> = lookup_host((host, port))
        .await
        .map_err(|_| "无法解析 NAS 地址")?
        .collect();
    if addrs.is_empty() || addrs.iter().any(|a| !allowed_ip(a.ip(), loopback)) {
        return Err("NAS 解析到了未获准的本机或保留地址");
    }
    // DNS 结果固定到连接，保留原域名做 TLS 校验；代理和重定向不能改变实际目的地。
    Client::builder()
        .resolve_to_addrs(host, &addrs)
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(Duration::from_secs(12))
        .read_timeout(Duration::from_secs(120))
        .build()
        .map_err(|_| "无法创建 NAS 连接")
}

async fn execute(
    task: Task,
    download: Url,
    upload: Url,
    tx: &Publisher,
) -> Result<(String, u64), String> {
    let processor = validate_processor(&task).map_err(|e| e.1)?;
    let directory = Arc::new(tempfile::tempdir().map_err(|_| "无法创建本机任务临时目录")?);
    let source = directory.path().join("input");
    let mut input = File::create(&source)
        .await
        .map_err(|_| "无法创建下载文件")?;
    publish(tx, "download", 0, None, None);
    let response = pinned_client(&download)
        .await?
        .get(download)
        .send()
        .await
        .map_err(|_| "NAS 下载连接失败")?;
    if !response.status().is_success() {
        return Err("NAS 拒绝下载，请检查签名地址是否过期".into());
    }
    let total = response.content_length();
    let (input_limit, limit_error) = match processor {
        Processor::Image => (
            crate::processor_image::MAX_INPUT_BYTES,
            "图片超过 128 MiB 上限",
        ),
        _ => (MAX_BYTES, "文件超过 32 GiB 上限"),
    };
    if total.is_some_and(|n| n > input_limit) {
        return Err(limit_error.into());
    }
    let mut stream = response.bytes_stream();
    let mut size = 0;
    let mut hash = Sha256::new();
    let mut last = Instant::now();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|_| "NAS 下载中断")?;
        size += chunk.len() as u64;
        if size > input_limit {
            return Err(limit_error.into());
        }
        input
            .write_all(&chunk)
            .await
            .map_err(|_| "临时文件写入失败，请检查磁盘空间")?;
        hash.update(&chunk);
        if last.elapsed() >= Duration::from_millis(200) {
            publish(tx, "download", size, total, None);
            last = Instant::now();
        }
    }
    input.flush().await.map_err(|_| "临时文件写入失败")?;
    if total.is_some_and(|n| n != size) {
        return Err("下载文件大小不一致".into());
    }
    publish(tx, "download", size, total, None);
    publish(tx, "process", 0, Some(size), None);
    if let Some(expected) = task.expected_sha256 {
        if !expected.eq_ignore_ascii_case(&hex::encode(hash.finalize())) {
            return Err("下载内容 SHA-256 校验失败".into());
        }
    }
    drop(input);
    let result = directory.path().join("output");
    let params = if task.params.is_null() {
        json!({})
    } else {
        task.params
    };
    let (path, mime) = match processor {
        Processor::PassthroughVerify | Processor::ImageCopy => (source, "application/octet-stream"),
        Processor::Image => {
            let dest = result.clone();
            // 阻塞线程持有目录，超时退出时仍能在计算结束后清理临时文件。
            let guard = directory.clone();
            let mime = tokio::task::spawn_blocking(move || {
                let _guard = guard;
                crate::processor_image::process(&task.command, &params, &source, &dest)
            })
            .await
            .map_err(|_| "图像处理线程意外结束")??;
            (result, mime)
        }
        Processor::Media => {
            let mime =
                crate::processor_media::process(&task.command, &params, &source, &result).await?;
            (result, mime)
        }
    };
    let output = File::open(path).await.map_err(|_| "无法读取处理结果")?;
    let output_len = output
        .metadata()
        .await
        .map_err(|_| "无法获取结果大小")?
        .len();
    if output_len > MAX_BYTES {
        return Err("处理结果超过 32 GiB 上限".into());
    }
    publish(tx, "process", size, Some(size), None);
    publish(tx, "upload", 0, Some(output_len), None);
    let progress = tx.clone();
    let mut sent = 0;
    let mut last = Instant::now();
    let body = ReaderStream::with_capacity(output, 64 * 1024).inspect(move |result| {
        if let Ok(buf) = result {
            sent += buf.len() as u64;
            if sent == output_len || last.elapsed() >= Duration::from_millis(200) {
                publish(&progress, "upload", sent, Some(output_len), None);
                last = Instant::now();
            }
        }
    });
    let response = pinned_client(&upload)
        .await?
        .post(upload)
        .header("Content-Type", mime)
        .header("Content-Length", output_len)
        .body(reqwest::Body::wrap_stream(body))
        .send()
        .await
        .map_err(|_| "NAS 上传连接失败")?;
    if !response.status().is_success() {
        return Err("NAS 拒绝上传，请检查签名地址是否过期".into());
    }
    let mut data = Vec::new();
    let mut stream = response.bytes_stream();
    while let Some(chunk) = stream.next().await {
        let bytes = chunk.map_err(|_| "NAS 上传回执中断")?;
        if data.len() + bytes.len() > 16 * 1024 {
            return Err("NAS 上传回执过大".into());
        }
        data.extend_from_slice(&bytes);
    }
    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Receipt {
        asset_id: String,
    }
    let receipt: Receipt = serde_json::from_slice(&data).map_err(|_| "NAS 回执缺少有效资产编号")?;
    if receipt.asset_id.trim().is_empty() || receipt.asset_id.len() > 512 {
        return Err("NAS 回执缺少有效资产编号".into());
    }
    if tx.borrow().last().unwrap().bytes != output_len {
        return Err("NAS 在文件传输完成前返回了回执".into());
    }
    Ok((receipt.asset_id, output_len))
}

#[cfg(test)]
mod tests {
    use super::*;
    use futures_util::pin_mut;

    #[test]
    fn nas_origins_are_exact_and_resolved_addresses_are_checked() {
        let service = TransferService::new(vec!["https://nas.example:8443".into()]);
        assert!(service
            .validate_url("https://nas.example:8443/media/id?sig=one")
            .is_ok());
        for raw in [
            "http://nas.example:8443/media",
            "https://nas.example/media",
            "https://nas.example.attacker.example:8443/media",
            "https://user:password@nas.example:8443/media",
            "file:///C:/media",
            "http://127.0.0.1:8188/media",
            "https://nas.example:8443/media#x",
        ] {
            assert!(service.validate_url(raw).is_err());
        }
        assert!(allowed_ip("192.168.1.32".parse().unwrap(), false));
        assert!(allowed_ip("127.0.0.1".parse().unwrap(), true));
        for ip in [
            "127.0.0.1",
            "::1",
            "::ffff:127.0.0.1",
            "169.254.169.254",
            "fe80::1",
            "::",
        ] {
            assert!(!allowed_ip(ip.parse().unwrap(), false));
        }
    }

    #[tokio::test]
    async fn late_subscription_replays_phases_then_closes() {
        let service = TransferService::new(vec![]);
        let (tx, _) = watch::channel(vec![Progress {
            task_id: "task".into(),
            stage: "queued",
            bytes: 0,
            total: None,
            asset_id: None,
            error: None,
            updated: Some(Instant::now()),
        }]);
        service
            .tasks
            .lock()
            .unwrap()
            .insert("task".into(), tx.clone());
        for phase in ["download", "process", "upload"] {
            publish(&tx, phase, 0, Some(100), None);
            publish(&tx, phase, 100, Some(100), None);
        }
        publish(&tx, "complete", 100, Some(100), Some(Ok("asset".into())));
        let events = service.events("task").unwrap();
        pin_mut!(events);
        for phase in ["queued", "download", "process", "upload", "complete"] {
            let frame = events.next().await.unwrap().unwrap();
            let text = std::str::from_utf8(&frame).unwrap();
            assert!(text.contains(&format!("\"stage\":\"{phase}\"")));
        }
        assert!(events.next().await.is_none());
    }
}
