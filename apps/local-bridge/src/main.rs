mod comfy;
mod host_layout;
mod pairing;
mod processor_image;
mod processor_media;
mod runtime;
mod transfer;

use bytes::Bytes;
use futures_util::TryStreamExt;
use http_body_util::{combinators::UnsyncBoxBody, BodyExt, Full, Limited, StreamBody};
use hyper::{
    body::{Frame, Incoming},
    header, Method, Request, Response, StatusCode,
};
use hyper_util::rt::{TokioIo, TokioTimer};
use serde_json::{json, Value};
use std::{
    convert::Infallible,
    io::{self, BufRead},
    path::PathBuf,
    sync::{Arc, Mutex},
    time::Duration,
};
use tokio::net::TcpListener;

type BoxError = Box<dyn std::error::Error + Send + Sync>;
pub type Reply = Response<UnsyncBoxBody<Bytes, BoxError>>;
const CAPABILITIES: &[&str] = &[
    "runtime_env",
    "local_models_status",
    "local_model_download",
    "local_model_delete",
    "local_llm_detect",
    "comfy_set_dir",
    "runtime_install_progress",
    "runtime_install_prepare",
    "comfy_proxy",
    "transfer_stream",
    "local_upscale",
    "local_denoise",
    "vectorize_image",
    "media_probe",
    "media_transcode",
    "host_layout_detect",
    "host_layout_execute",
    "host_layout_stage_assets",
];

const JSON_BODY_LIMIT: usize = 64 * 1024;
// A single 64 MiB asset expands to about 85.4 MiB as Base64.
const STAGE_RPC_BODY_LIMIT: usize = 96 * 1024 * 1024;

fn reply(status: StatusCode, value: Value) -> Reply {
    Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, "application/json; charset=utf-8")
        .body(
            Full::new(Bytes::from(value.to_string()))
                .map_err(|x| match x {})
                .boxed_unsync(),
        )
        .unwrap()
}
pub fn failure(status: StatusCode, message: &str) -> Reply {
    reply(status, json!({"error":message}))
}
fn api_error((code, msg): (u16, &str)) -> Reply {
    failure(
        StatusCode::from_u16(code).unwrap_or(StatusCode::INTERNAL_SERVER_ERROR),
        msg,
    )
}

struct App {
    origins: Vec<String>,
    port: u16,
    pairing: Mutex<pairing::Pairing>,
    transfers: transfer::TransferService,
}

async fn json_body(req: Request<Incoming>, limit: usize) -> Result<(Value, usize), Reply> {
    if !req
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|v| {
            v.split(';')
                .next()
                .unwrap()
                .trim()
                .eq_ignore_ascii_case("application/json")
        })
    {
        return Err(failure(
            StatusCode::UNSUPPORTED_MEDIA_TYPE,
            "请使用 application/json",
        ));
    }
    let body = tokio::time::timeout(
        Duration::from_secs(15),
        Limited::new(req.into_body(), limit).collect(),
    )
    .await
    .map_err(|_| failure(StatusCode::REQUEST_TIMEOUT, "读取请求超时"))?
    .map_err(|_| failure(StatusCode::PAYLOAD_TOO_LARGE, "请求过大或读取失败"))?;
    let body = body.to_bytes();
    serde_json::from_slice(&body)
        .map(|value| (value, body.len()))
        .map_err(|_| failure(StatusCode::BAD_REQUEST, "JSON 请求无效"))
}

async fn route(app: &App, req: Request<Incoming>, origin: &str) -> Reply {
    let path = req.uri().path().to_owned();
    if req.method() == Method::OPTIONS {
        return Response::builder()
            .status(204)
            .header("access-control-allow-private-network", "true")
            .header(
                "access-control-allow-headers",
                "Authorization, Content-Type",
            )
            .header("access-control-allow-methods", "GET, POST, OPTIONS")
            .body(
                Full::new(Bytes::new())
                    .map_err(|x| match x {})
                    .boxed_unsync(),
            )
            .unwrap();
    }
    if req.method() == Method::GET && path == "/api/health" {
        return reply(
            StatusCode::OK,
            json!({"version":env!("CARGO_PKG_VERSION"),"requiresPairing":true,"paired":app.pairing.lock().unwrap().paired_with(origin),"capabilities":CAPABILITIES}),
        );
    }
    if req.method() == Method::POST && path == "/api/pair" {
        let v = match json_body(req, JSON_BODY_LIMIT).await {
            Ok((v, _)) => v,
            Err(r) => return r,
        };
        return match app
            .pairing
            .lock()
            .unwrap()
            .pair(origin, v["code"].as_str().unwrap_or(""))
        {
            Ok(token) => reply(StatusCode::OK, json!({"token":token})),
            Err(e) => api_error(e),
        };
    }
    let token = req
        .headers()
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer "))
        .unwrap_or("");
    if !app.pairing.lock().unwrap().authorized(origin, token) {
        let _ = tokio::time::timeout(
            Duration::from_millis(500),
            Limited::new(req.into_body(), 256 * 1024).collect(),
        )
        .await;
        return failure(StatusCode::UNAUTHORIZED, "需要有效的本机配对凭证");
    }
    if path.starts_with("/api/comfy/") {
        return comfy::proxy(req).await;
    }
    if req.method() == Method::POST && path.starts_with("/api/model-cache/") {
        return runtime::models::receive(req).await;
    }
    if req.method() == Method::POST && path.starts_with("/api/runtime-cache/") {
        return runtime::engine::receive(req).await;
    }
    if req.method() == Method::GET {
        if let Some(id) = path.strip_prefix("/api/events/") {
            return match app.transfers.events(id) {
                Ok(stream) => Response::builder()
                    .header(header::CONTENT_TYPE, "text/event-stream")
                    .body(
                        StreamBody::new(stream.map_ok(Frame::data).map_err(|e| match e {}))
                            .boxed_unsync(),
                    )
                    .unwrap(),
                Err(e) => api_error(e),
            };
        }
    }
    if req.method() == Method::POST && (path == "/api/transfer/run" || path == "/api/rpc") {
        let limit = if path == "/api/rpc" { STAGE_RPC_BODY_LIMIT } else { JSON_BODY_LIMIT };
        let (mut v, size) = match json_body(req, limit).await {
            Ok(body) => body,
            Err(r) => return r,
        };
        if path == "/api/transfer/run" {
            return match app.transfers.run(v) {
                Ok(v) => reply(StatusCode::ACCEPTED, v),
                Err(e) => api_error(e),
            };
        }
        let params = v.as_object_mut().and_then(|obj| obj.remove("params")).unwrap_or_else(|| json!({}));
        let cmd = v["command"].as_str().unwrap_or("");
        if size > JSON_BODY_LIMIT && cmd != "host_layout_stage_assets" {
            return failure(StatusCode::PAYLOAD_TOO_LARGE, "请求过大或读取失败");
        }
        let result = match cmd {
            "runtime_env_detect"
            | "runtime_install_component"
            | "runtime_install_progress"
            | "runtime_install_prepare"
            | "local_models_status"
            | "local_model_download"
            | "local_model_delete"
            | "local_llm_detect"
            | "runtime_mirror_cancel"
            | "system_stats" => runtime::rpc(cmd, params, origin).await,
            "comfy_set_dir"
            | "comfy_bg_status"
            | "comfy_bg_logs"
            | "comfy_bg_stop"
            | "comfy_bg_start"
            | "comfy_launch_direct" => comfy::rpc(cmd, params).await,
            "host_layout_detect" | "host_layout_execute" | "host_layout_stage_assets" => {
                host_layout::rpc(cmd, params).await
            }
            _ => return failure(StatusCode::BAD_REQUEST, "未知的本地命令"),
        };
        return match result {
            Ok(result) => reply(StatusCode::OK, json!({"result":result})),
            Err(e) => failure(StatusCode::BAD_REQUEST, &e),
        };
    }
    failure(StatusCode::NOT_FOUND, "接口不存在")
}

async fn handle(app: Arc<App>, req: Request<Incoming>) -> Result<Reply, Infallible> {
    let expected = format!("127.0.0.1:{}", app.port);
    if req
        .headers()
        .get(header::HOST)
        .and_then(|v| v.to_str().ok())
        != Some(&expected)
        || req.uri().authority().is_some()
    {
        return Ok(failure(StatusCode::FORBIDDEN, "目标地址不在本机监听范围内"));
    }
    let mut origins = req.headers().get_all(header::ORIGIN).iter();
    let origin = origins.next().cloned();
    if origins.next().is_some()
        || !origin
            .as_ref()
            .is_some_and(|h| app.origins.iter().any(|o| o.as_bytes() == h.as_bytes()))
    {
        return Ok(failure(StatusCode::FORBIDDEN, "请求来源未获许可"));
    }
    let origin = origin.unwrap();
    let mut response = route(&app, req, origin.to_str().unwrap()).await;
    response
        .headers_mut()
        .insert("access-control-allow-origin", origin);
    response.headers_mut().insert(
        header::VARY,
        "Origin, Access-Control-Request-Private-Network"
            .parse()
            .unwrap(),
    );
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, "no-store".parse().unwrap());
    response
        .headers_mut()
        .insert("x-content-type-options", "nosniff".parse().unwrap());
    Ok(response)
}

async fn serve(listener: TcpListener, app: Arc<App>) -> io::Result<()> {
    let slots = Arc::new(tokio::sync::Semaphore::new(128));
    loop {
        let permit = slots.clone().acquire_owned().await.unwrap();
        let (socket, _) = listener.accept().await?;
        let app = app.clone();
        tokio::spawn(async move {
            let _permit = permit;
            let _ = hyper::server::conn::http1::Builder::new()
                .timer(TokioTimer::new())
                .header_read_timeout(Duration::from_secs(10))
                .serve_connection(
                    TokioIo::new(socket),
                    hyper::service::service_fn(move |req| handle(app.clone(), req)),
                )
                .await;
        });
    }
}

#[derive(Default, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct Config {
    #[serde(default)]
    allowed_origins: Option<Vec<String>>,
    port: Option<u16>,
}
fn check_origins(origins: &[String]) -> io::Result<()> {
    for origin in origins {
        let valid = reqwest::Url::parse(origin).ok().is_some_and(|u| {
            matches!(u.scheme(), "http" | "https")
                && !origin.contains('*')
                && u.origin().ascii_serialization() == *origin
        });
        if !valid {
            return Err(io::Error::other(
                "白名单须为完整、规范化的 HTTP(S) 来源，不含路径和通配符",
            ));
        }
    }
    Ok(())
}

#[tokio::main]
async fn main() -> Result<(), BoxError> {
    let dir =
        PathBuf::from(std::env::var_os("APPDATA").ok_or("缺少 APPDATA")?).join("momo-local-bridge");
    std::fs::create_dir_all(&dir)?;
    let mut cfg: Config = match std::fs::read(dir.join("config.json")) {
        Ok(v) => serde_json::from_slice(&v)?,
        Err(e) if e.kind() == io::ErrorKind::NotFound => Config::default(),
        Err(e) => return Err(e.into()),
    };
    let mut args = std::env::args().skip(1);
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--port" => cfg.port = Some(args.next().ok_or("缺少监听端口")?.parse()?),
            "--allowed-origins" => {
                cfg.allowed_origins = Some(
                    args.next()
                        .ok_or("缺少来源列表")?
                        .split(',')
                        .map(|v| v.trim().to_owned())
                        .collect(),
                )
            }
            _ => return Err("未知启动参数".into()),
        }
    }
    let defaults: Config = serde_json::from_str(include_str!("../config.example.json"))?;
    let origins = cfg
        .allowed_origins
        .or(defaults.allowed_origins)
        .unwrap_or_default();
    check_origins(&origins)?;
    let port = cfg.port.unwrap_or(14310);
    if port == 0 || (!cfg!(debug_assertions) && port != 14310) {
        return Err("本机引擎仅允许监听 127.0.0.1:14310".into());
    }
    let listener = TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, port)).await?;
    let mut pairing = pairing::Pairing::open(dir.join("credential.json"))?;
    eprintln!(
        "本机配对码 {}，五分钟内有效。在本控制台输入 refresh 并回车可刷新。",
        pairing.refresh()?
    );
    let app = Arc::new(App {
        port,
        transfers: transfer::TransferService::new(origins.clone()),
        origins,
        pairing: Mutex::new(pairing),
    });
    let local = app.clone();
    std::thread::spawn(move || {
        for line in io::stdin().lock().lines().map_while(Result::ok) {
            if line.trim() == "refresh" {
                match local.pairing.lock().unwrap().refresh() {
                    Ok(code) => eprintln!("本机配对码 {code}，五分钟内有效。"),
                    Err(e) => eprintln!("{e}"),
                }
            }
        }
    });
    Ok(serve(listener, app).await?)
}

#[cfg(test)]
mod tests;
