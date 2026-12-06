use super::{configured_port, manager, settings};
use crate::{failure, Reply};
use futures_util::TryStreamExt;
use http_body_util::{BodyExt, Limited, StreamBody};
use hyper::{
    body::{Frame, Incoming},
    header, Method, Request, Response, StatusCode,
};
use serde_json::Value;
use std::time::Duration;

pub(super) fn client() -> Result<reqwest::Client, reqwest::Error> {
    reqwest::Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(Duration::from_secs(3))
        .read_timeout(Duration::from_secs(120))
        .build()
}

// 白名单固定上游路径和方法，禁止借代理访问扩展管理、用户文件和任意自定义路由。
fn endpoint_allowed(method: &Method, path: &str) -> bool {
    let segment = |part: &str| {
        !part.is_empty()
            && part.len() <= 180
            && part
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
    };
    if method == Method::GET {
        matches!(
            path,
            "system_stats"
                | "queue"
                | "prompt"
                | "history"
                | "object_info"
                | "view"
                | "models"
                | "embeddings"
        ) || ["history/", "object_info/", "models/"]
            .iter()
            .any(|prefix| path.strip_prefix(prefix).is_some_and(segment))
    } else {
        method == Method::POST
            && matches!(
                path,
                "prompt" | "queue" | "interrupt" | "free" | "upload/image"
            )
    }
}

pub(super) fn relative(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 1024
        && value.split('/').all(|part| {
            let basename = part.split('.').next().unwrap_or("").to_ascii_uppercase();
            !part.is_empty()
                && !part.ends_with(['.', ' '])
                && !part.starts_with('.')
                && !matches!(
                    basename.as_str(),
                    "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$"
                )
                && !(basename.starts_with("LPT") || basename.starts_with("COM"))
                    .then(|| &basename[3..])
                    .is_some_and(|n| {
                        matches!(
                            n,
                            "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "¹" | "²" | "³"
                        )
                    })
                && !part
                    .chars()
                    .any(|ch| ch.is_control() || "\\:*?\"<>|%".contains(ch))
        })
}

fn safe_query(path: &str, url: &reqwest::Url) -> bool {
    url.query_pairs().all(|(k, v)| match (path, k.as_ref()) {
        ("view", "filename") => relative(&v),
        ("view", "subfolder") => v.is_empty() || relative(&v),
        ("view", "type") => matches!(v.as_ref(), "input" | "output" | "temp"),
        ("view", "preview" | "channel") => {
            v.len() < 64 && v.bytes().all(|b| b.is_ascii_alphanumeric() || b == b';')
        }
        ("history", "max_items" | "offset") => v.parse::<u16>().is_ok(),
        (_, "t" | "rand") => v.len() < 64 && v.bytes().all(|b| b.is_ascii_digit() || b == b'.'),
        _ => false,
    })
}

fn prompt_allowed(payload: &Value, extra: &[String]) -> bool {
    // 自定义节点可运行本机代码，只有本机用户显式信任该类后才开放。
    let Some(nodes) = payload.get("prompt").and_then(Value::as_object) else {
        return false;
    };
    !nodes.is_empty()
        && nodes.len() <= 4096
        && nodes.values().all(|node| {
            let Some(class) = node.get("class_type").and_then(Value::as_str) else {
                return false;
            };
            let Some(inputs) = node.get("inputs").and_then(Value::as_object) else {
                return false;
            };
            let allowed = matches!(
                class,
                "KSampler"
                    | "KSamplerAdvanced"
                    | "CLIPTextEncode"
                    | "VAEDecode"
                    | "VAEEncode"
                    | "EmptyLatentImage"
                    | "CheckpointLoaderSimple"
                    | "VAELoader"
                    | "LoraLoader"
                    | "LoadImage"
                    | "SaveImage"
                    | "PreviewImage"
                    | "ImageScale"
                    | "ImageScaleBy"
                    | "ImageBatch"
                    | "ImageInvert"
                    | "LatentUpscale"
                    | "CLIPSetLastLayer"
            ) || extra.iter().any(|s| s == class);
            allowed
                && inputs.iter().all(|(key, val)| {
                    if matches!(
                        key.as_str(),
                        "filename_prefix" | "ckpt_name" | "vae_name" | "lora_name"
                    ) || class == "LoadImage" && key == "image"
                    {
                        val.as_str().is_some_and(relative)
                    } else {
                        true
                    }
                })
        })
}

pub async fn proxy(req: Request<Incoming>) -> Reply {
    let path = req.uri().path().strip_prefix("/api/comfy/").unwrap_or("");
    if !endpoint_allowed(req.method(), path) {
        return failure(StatusCode::FORBIDDEN, "未授权的 ComfyUI API");
    }
    let Ok(config) = settings() else {
        return failure(StatusCode::INTERNAL_SERVER_ERROR, "本机配置不可用");
    };
    let Ok(default_port) = configured_port(&config) else {
        return failure(StatusCode::INTERNAL_SERVER_ERROR, "ComfyUI 端口无效");
    };
    let port = {
        let mut state = manager().lock().await;
        if state.refresh().is_err() {
            return failure(StatusCode::SERVICE_UNAVAILABLE, "后台引擎状态不可用");
        }
        state.port.unwrap_or(default_port)
    };
    let Ok(mut url) = reqwest::Url::parse(&format!("http://127.0.0.1:{port}/{path}")) else {
        return failure(StatusCode::BAD_REQUEST, "无效路径");
    };
    url.set_query(req.uri().query());
    if !safe_query(path, &url) {
        return failure(StatusCode::BAD_REQUEST, "请求查询参数无效");
    }
    let Ok(client) = client() else {
        return failure(StatusCode::INTERNAL_SERVER_ERROR, "代理初始化失败");
    };
    let mut upstream = client.request(req.method().clone(), url);
    if req.method() == Method::POST {
        if path == "upload/image" {
            let content_type = req
                .headers()
                .get(header::CONTENT_TYPE)
                .and_then(|v| v.to_str().ok())
                .unwrap_or("");
            let Some(boundary) = super::upload::boundary(content_type).map(str::to_owned) else {
                return failure(StatusCode::BAD_REQUEST, "请使用带边界标识的素材表单");
            };
            let body = Limited::new(req.into_body(), 2usize * 1024 * 1024 * 1024)
                .into_data_stream()
                .map_err(std::io::Error::other);
            let reader = tokio_util::io::StreamReader::new(body);
            let (file, len) = match tokio::time::timeout(
                Duration::from_secs(600),
                super::upload::validated(reader, &boundary),
            )
            .await
            {
                Ok(Ok(file)) => file,
                Ok(Err(_)) => return failure(StatusCode::BAD_REQUEST, "素材表单或路径无效"),
                Err(_) => return failure(StatusCode::REQUEST_TIMEOUT, "素材上传超时"),
            };
            upstream = upstream
                .header(
                    header::CONTENT_TYPE,
                    format!("multipart/form-data; boundary={boundary}"),
                )
                .header(header::CONTENT_LENGTH, len)
                .body(reqwest::Body::wrap_stream(
                    tokio_util::io::ReaderStream::new(file),
                ));
        } else {
            let is_prompt = path == "prompt";
            let bytes = match Limited::new(req.into_body(), 8 * 1024 * 1024)
                .collect()
                .await
            {
                Ok(v) => v.to_bytes(),
                Err(_) => return failure(StatusCode::PAYLOAD_TOO_LARGE, "请求体过大或不完整"),
            };
            if is_prompt {
                let Ok(mut data) = serde_json::from_slice::<Value>(&bytes) else {
                    return failure(StatusCode::BAD_REQUEST, "工作流 JSON 无效");
                };
                if !prompt_allowed(&data, &config.comfy_allowed_nodes) {
                    return failure(
                        StatusCode::FORBIDDEN,
                        "工作流节点或文件路径超出本机授权范围",
                    );
                }
                // 除客户端标识与节点图外不向第三方扩展转传钩子参数。
                if let Some(obj) = data.as_object_mut() {
                    obj.retain(|k, _| k == "prompt" || k == "client_id");
                }
                upstream = upstream.json(&data);
            } else {
                upstream = upstream
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(bytes);
            }
        }
    }
    let Ok(result) = upstream.send().await else {
        return failure(StatusCode::BAD_GATEWAY, "本机 ComfyUI 未连接或未响应");
    };
    if result.status().is_redirection() {
        return failure(StatusCode::BAD_GATEWAY, "ComfyUI 返回了重定向");
    }
    let mut response = Response::builder()
        .status(result.status())
        .header("x-content-type-options", "nosniff")
        .header("cache-control", "no-store");
    for key in [header::CONTENT_TYPE, header::CONTENT_LENGTH] {
        if let Some(value) = result.headers().get(&key) {
            response = response.header(key, value);
        }
    }
    let stream = result
        .bytes_stream()
        .map_ok(Frame::data)
        .map_err(|e| -> Box<dyn std::error::Error + Send + Sync> { Box::new(e) });
    response
        .body(StreamBody::new(stream).boxed_unsync())
        .unwrap_or_else(|_| failure(StatusCode::BAD_GATEWAY, "上游响应无效"))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn api_boundary() {
        for path in [
            "//example.org",
            "manager/install",
            "object_info/../prompt",
            "view%2f..",
            "userdata",
        ] {
            assert!(!endpoint_allowed(&Method::GET, path));
        }
        assert!(endpoint_allowed(&Method::GET, "object_info/LoadImage"));
        for path in [
            "../model",
            "c:/secrets",
            "CON.png",
            "com1.png",
            r"a\b",
            "/top",
            "./hi",
            "dir/.. /secret",
        ] {
            assert!(!relative(path));
        }
        assert!(relative("海报/2026.png"));
    }
    #[test]
    fn local_node_trust() {
        let mut data =
            serde_json::json!({"prompt":{"1":{"class_type":"CustomPreview","inputs":{}}}});
        assert!(!prompt_allowed(&data, &[]));
        assert!(prompt_allowed(&data, &["CustomPreview".into()]));
        data["prompt"]["1"] =
            serde_json::json!({"class_type":"LoadImage","inputs":{"image":"../secret.png"}});
        assert!(!prompt_allowed(&data, &[]));
    }
}
