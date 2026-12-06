use super::*;
use sha2::{Digest, Sha256};
use std::sync::atomic::{AtomicUsize, Ordering};

const CHUNK: &[u8] = &[0xa5; 65536];
const COUNT: usize = 192;

#[tokio::test]
async fn paired_host_layout_rpc_stages_a_real_path_beyond_the_default_json_limit() {
    let origin = "https://canvas.example";
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let temp = tempfile::tempdir().unwrap();
    let mut pairing = pairing::Pairing::open(temp.path().join("credential.json")).unwrap();
    let code = pairing.refresh().unwrap();
    let token = pairing.pair(origin, &code).unwrap();
    let origins = vec![origin.to_owned()];
    let app = Arc::new(App {
        port: addr.port(),
        transfers: transfer::TransferService::new(origins.clone()),
        origins,
        pairing: Mutex::new(pairing),
    });
    let server = tokio::spawn(serve(listener, app));
    let client = reqwest::Client::builder().no_proxy().build().unwrap();
    let rpc = |command, params| {
        client
            .post(format!("http://{addr}/api/rpc"))
            .header(header::ORIGIN, origin)
            .bearer_auth(&token)
            .json(&json!({"command": command, "params": params}))
    };

    let detected = rpc("host_layout_detect", json!({})).send().await.unwrap();
    assert_eq!(detected.status(), StatusCode::OK);
    let result = detected.json::<Value>().await.unwrap();
    for app in ["photoshop", "coreldraw", "illustrator"] {
        assert!(result["result"][app].is_boolean());
    }

    // The decoded SVG contains a large ASCII comment, as a real vector asset can.
    let encoded = format!("PHN2Zz48IS0t{}LS0+PC9zdmc+", "YWFh".repeat(20_000));
    let params = json!({"items":[{"id":"logo","fileName":"品牌.svg","bytesBase64":encoded}]});
    let denied = client
        .post(format!("http://{addr}/api/rpc"))
        .header(header::ORIGIN, origin)
        .json(&json!({"command":"host_layout_stage_assets","params":params}))
        .send()
        .await
        .unwrap();
    assert_eq!(denied.status(), StatusCode::UNAUTHORIZED);

    let stage = rpc("host_layout_stage_assets", params)
        .send()
        .await
        .unwrap();
    assert_eq!(stage.status(), StatusCode::OK);
    let staged = stage.json::<Value>().await.unwrap();
    let item = &staged["result"][0];
    let path = std::path::Path::new(item["assetPath"].as_str().unwrap());
    let contents = std::fs::read_to_string(path).unwrap();
    std::fs::remove_file(path).unwrap();
    std::fs::remove_dir(path.parent().unwrap()).unwrap();
    assert!(path.is_absolute());
    assert_eq!(item["id"], "logo");
    assert_eq!(item["bytes"], contents.len());
    assert_eq!(
        contents,
        format!("<svg><!--{}--></svg>", "a".repeat(60_000))
    );

    let unsafe_job = rpc(
        "host_layout_execute",
        json!({"job":{
            "targetApp":"photoshop", "page":{"trimWidthMm":210,"trimHeightMm":297,"dpi":300},
            "outputDocumentPath":"G:"
        }}),
    )
    .send()
    .await
    .unwrap();
    assert_eq!(unsafe_job.status(), StatusCode::BAD_REQUEST);
    assert!(unsafe_job.json::<Value>().await.unwrap()["error"]
        .as_str()
        .unwrap()
        .contains("输出工程文档路径"));
    server.abort();
}

#[tokio::test]
async fn paired_http_and_streamed_nas_roundtrip() {
    let nas = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let origin = format!("http://{}", nas.local_addr().unwrap());
    let received = Arc::new(AtomicUsize::new(0));
    let uploaded = received.clone();
    tokio::spawn(async move {
        loop {
            let (s, _) = nas.accept().await.unwrap();
            let uploaded = uploaded.clone();
            tokio::spawn(async move {
                let _ = hyper::server::conn::http1::Builder::new()
                    .serve_connection(
                        TokioIo::new(s),
                        hyper::service::service_fn(move |mut r: Request<Incoming>| {
                            let uploaded = uploaded.clone();
                            async move {
                                let response = match (r.method(), r.uri().path()) {
                                    (&Method::GET, "/download") => {
                                        let frames =
                                            futures_util::stream::iter((0..COUNT).map(|_| {
                                                Ok::<_, BoxError>(Frame::data(Bytes::from_static(
                                                    CHUNK,
                                                )))
                                            }));
                                        Response::builder()
                                            .header(header::CONTENT_LENGTH, COUNT * CHUNK.len())
                                            .body(StreamBody::new(frames).boxed_unsync())
                                            .unwrap()
                                    }
                                    (&Method::POST, "/upload") => {
                                        while let Some(frame) = r.body_mut().frame().await {
                                            if let Ok(buf) = frame.unwrap().into_data() {
                                                assert!(buf.iter().all(|b| *b == 0xa5));
                                                uploaded.fetch_add(buf.len(), Ordering::SeqCst);
                                            }
                                        }
                                        reply(StatusCode::OK, json!({"assetId":"nas-asset-123"}))
                                    }
                                    _ => failure(StatusCode::NOT_FOUND, "测试路由不存在"),
                                };
                                Ok::<_, Infallible>(response)
                            }
                        }),
                    )
                    .await;
            });
        }
    });
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let url = format!("http://{addr}/api");
    let temp = tempfile::tempdir().unwrap();
    let file = temp.path().join("credential.json");
    let mut pairing = pairing::Pairing::open(file.clone()).unwrap();
    let code = pairing.refresh().unwrap();
    let origins = vec![origin.clone(), "https://alternate.example".into()];
    let app = Arc::new(App {
        port: addr.port(),
        transfers: transfer::TransferService::new(origins.clone()),
        origins,
        pairing: Mutex::new(pairing),
    });
    tokio::spawn(serve(listener, app));
    let client = reqwest::Client::builder()
        .no_proxy()
        .timeout(Duration::from_secs(90))
        .build()
        .unwrap();
    let denied = client
        .get(format!("{url}/health"))
        .header(header::ORIGIN, "https://untrusted.example")
        .send()
        .await
        .unwrap();
    assert_eq!(denied.status(), 403);
    assert!(denied
        .headers()
        .get("access-control-allow-origin")
        .is_none());
    let health = client
        .get(format!("{url}/health"))
        .header(header::ORIGIN, &origin)
        .send()
        .await
        .unwrap()
        .json::<Value>()
        .await
        .unwrap();
    assert!(health["requiresPairing"].as_bool().unwrap());
    let pre = client
        .request(Method::OPTIONS, format!("{url}/rpc"))
        .header(header::ORIGIN, &origin)
        .header("access-control-request-private-network", "true")
        .send()
        .await
        .unwrap();
    assert_eq!(pre.status(), 204);
    assert_eq!(pre.headers()["access-control-allow-origin"], origin);
    assert_eq!(
        pre.headers()["access-control-allow-private-network"],
        "true"
    );
    let post = |path: &str| {
        client
            .post(format!("{url}/{path}"))
            .header(header::ORIGIN, &origin)
    };
    for path in [
        "rpc",
        "transfer/run",
        "comfy/prompt",
        "model-cache/localsr-photo-s/status",
        "runtime-cache/pythonCore/status",
    ] {
        assert_eq!(
            post(path).json(&json!({})).send().await.unwrap().status(),
            401
        );
    }
    assert_eq!(
        client
            .get(format!("{url}/events/id"))
            .header(header::ORIGIN, &origin)
            .send()
            .await
            .unwrap()
            .status(),
        401
    );
    let wrong = if code == "000000" { "000001" } else { "000000" };
    assert_eq!(
        post("pair")
            .json(&json!({"code":wrong}))
            .send()
            .await
            .unwrap()
            .status(),
        401
    );
    let body = post("pair")
        .json(&json!({"code":code}))
        .send()
        .await
        .unwrap()
        .error_for_status()
        .unwrap()
        .json::<Value>()
        .await
        .unwrap();
    let token = body["token"].as_str().unwrap();
    let rejected = post("rpc")
        .bearer_auth(token)
        .json(&json!({"command":"comfy_set_dir","params":{"dir":temp.path()}}))
        .send()
        .await
        .unwrap();
    assert_eq!(rejected.status(), StatusCode::BAD_REQUEST);
    assert!(rejected.json::<Value>().await.unwrap()["error"]
        .as_str()
        .unwrap()
        .contains("main.py"));
    assert!(pairing::Pairing::open(file)
        .unwrap()
        .authorized(&origin, token));
    assert_eq!(
        post("pair")
            .json(&json!({"code":code}))
            .send()
            .await
            .unwrap()
            .status(),
        401
    );
    assert_eq!(
        client
            .post(format!("{url}/rpc"))
            .header(header::ORIGIN, "https://alternate.example")
            .bearer_auth(token)
            .send()
            .await
            .unwrap()
            .status(),
        401
    );
    for command in ["runtime_env_detect", "system_stats"] {
        let data = post("rpc")
            .bearer_auth(token)
            .json(&json!({"command":command,"params":{}}))
            .send()
            .await
            .unwrap()
            .error_for_status()
            .unwrap()
            .json::<Value>()
            .await
            .unwrap();
        assert!(data["result"].is_object(), "{data}");
    }
    assert_eq!(
        post("rpc")
            .bearer_auth(token)
            .json(&json!({"command":"shell"}))
            .send()
            .await
            .unwrap()
            .status(),
        400
    );
    let mut hash = Sha256::new();
    for _ in 0..COUNT {
        hash.update(CHUNK)
    }
    let task = json!({"taskId":"test-roundtrip","command":"passthrough_verify","params":{},"expectedSha256":hex::encode(hash.finalize()),"downloadUrl":format!("{origin}/download"),"uploadUrl":format!("{origin}/upload")});
    let run = post("transfer/run")
        .bearer_auth(token)
        .json(&task)
        .send()
        .await
        .unwrap();
    assert_eq!(run.status(), 202, "{}", run.text().await.unwrap());
    let events = client
        .get(format!("{url}/events/test-roundtrip"))
        .header(header::ORIGIN, &origin)
        .bearer_auth(token)
        .send()
        .await
        .unwrap();
    assert_eq!(events.headers()[header::CONTENT_TYPE], "text/event-stream");
    let events = events.text().await.unwrap();
    assert!(
        events.contains("event: complete") && events.contains("nas-asset-123"),
        "{events}"
    );
    assert_eq!(received.load(Ordering::SeqCst), COUNT * CHUNK.len());
}

#[test]
fn local_refresh_and_cooldown() {
    let tmp = tempfile::tempdir().unwrap();
    let mut p = pairing::Pairing::open(tmp.path().join("credential.json")).unwrap();
    p.refresh().unwrap();
    for _ in 0..5 {
        assert_eq!(p.pair("https://nas.example", "").unwrap_err().0, 401)
    }
    let code = p.refresh().unwrap();
    assert_eq!(p.pair("https://nas.example", &code).unwrap_err().0, 429);
}

fn processor_fixture() -> image::RgbaImage {
    // 两块纯色叠加各通道独立的确定性颗粒，保留左侧透明边缘。
    let mut state = 37u32;
    image::RgbaImage::from_fn(48, 32, |x, _| {
        let base = if x < 24 { [120, 60, 40] } else { [30, 160, 80] };
        let [r, g, b] = base.map(|v| {
            state = state.wrapping_mul(1664525).wrapping_add(1013904223);
            (v + ((state >> 24) % 17) as i32 - 8) as u8
        });
        image::Rgba([r, g, b, if x < 5 { 0 } else { 255 }])
    })
}

// 独立的 NAS HTTP 服务记录实际回传的请求头和正文；用任务事件等待整个传输完成。
async fn run_image_roundtrip(command: &str, params: Value, mime: &str) -> Bytes {
    let mut png = std::io::Cursor::new(Vec::new());
    processor_fixture()
        .write_to(&mut png, image::ImageFormat::Png)
        .unwrap();
    let png = Bytes::from(png.into_inner());
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let origin = format!("http://{}", listener.local_addr().unwrap());
    let upload = Arc::new(Mutex::new(None));
    let received = upload.clone();
    let server = tokio::spawn(async move {
        loop {
            let (socket, _) = listener.accept().await.unwrap();
            let png = png.clone();
            let upload = upload.clone();
            tokio::spawn(async move {
                let _ = hyper::server::conn::http1::Builder::new()
                    .serve_connection(
                        TokioIo::new(socket),
                        hyper::service::service_fn(move |req: Request<Incoming>| {
                            let png = png.clone();
                            let upload = upload.clone();
                            async move {
                                let response = match (req.method(), req.uri().path()) {
                                    (&Method::GET, "/source") => Response::builder()
                                        .header(header::CONTENT_TYPE, "image/png")
                                        .body(
                                            Full::new(png)
                                                .map_err(|never| match never {})
                                                .boxed_unsync(),
                                        )
                                        .unwrap(),
                                    (&Method::POST, "/result") => {
                                        let content_type = req.headers()[header::CONTENT_TYPE]
                                            .to_str()
                                            .unwrap()
                                            .to_owned();
                                        let bytes =
                                            req.into_body().collect().await.unwrap().to_bytes();
                                        *upload.lock().unwrap() = Some((content_type, bytes));
                                        reply(StatusCode::OK, json!({"assetId":"processed-image"}))
                                    }
                                    _ => failure(StatusCode::NOT_FOUND, "测试路由不存在"),
                                };
                                Ok::<_, Infallible>(response)
                            }
                        }),
                    )
                    .await;
            });
        }
    });
    let service = transfer::TransferService::new(vec![origin.clone()]);
    service
        .run(json!({
            "taskId": command, "command": command, "params": params,
            "downloadUrl": format!("{origin}/source"), "uploadUrl": format!("{origin}/result")
        }))
        .unwrap();
    let events: Vec<Bytes> = tokio::time::timeout(
        Duration::from_secs(60),
        service.events(command).unwrap().try_collect(),
    )
    .await
    .expect("等待本机处理超时")
    .unwrap();
    server.abort();
    let events = String::from_utf8(events.concat()).unwrap();
    for stage in ["download", "process", "upload", "complete"] {
        assert!(
            events.contains(&format!(r#""stage":"{stage}""#)),
            "{events}"
        );
    }
    assert!(events.contains("processed-image"), "{events}");
    let (content_type, bytes) = received.lock().unwrap().take().expect("NAS 未收到处理结果");
    assert_eq!(content_type, mime);
    bytes
}

#[tokio::test]
async fn nas_upscale_returns_double_size_png_with_alpha() {
    let bytes = run_image_roundtrip(
        "local_upscale",
        json!({"scale": 2, "format": "png"}),
        "image/png",
    )
    .await;
    let output = image::load_from_memory_with_format(&bytes, image::ImageFormat::Png)
        .unwrap()
        .to_rgba8();
    assert_eq!(output.dimensions(), (96, 64));
    assert_eq!(output.get_pixel(0, 20)[3], 0);
    assert_eq!(output.get_pixel(70, 20)[3], 255);
}

#[tokio::test]
async fn nas_denoise_returns_filtered_png() {
    let bytes = run_image_roundtrip(
        "local_denoise",
        json!({"strength": 70, "preserveDetail": true}),
        "image/png",
    )
    .await;
    let output = image::load_from_memory_with_format(&bytes, image::ImageFormat::Png)
        .unwrap()
        .to_rgba8();
    let source = processor_fixture();
    assert_eq!(output.dimensions(), source.dimensions());
    assert!(output
        .pixels()
        .zip(source.pixels())
        .all(|(a, b)| a[3] == b[3]));
    assert!(output
        .pixels()
        .zip(source.pixels())
        .any(|(a, b)| b[3] == 255 && a != b));
}

#[tokio::test]
async fn nas_vectorize_returns_svg_paths() {
    let bytes = run_image_roundtrip("vectorize_image", json!({}), "image/svg+xml").await;
    let svg = std::str::from_utf8(&bytes).unwrap();
    let doc = roxmltree::Document::parse(svg).unwrap();
    assert!(doc
        .root_element()
        .has_tag_name(("http://www.w3.org/2000/svg", "svg")));
    assert!(doc.descendants().any(
        |node| node.has_tag_name("path") && node.attribute("d").is_some_and(|d| !d.is_empty())
    ));
}

#[tokio::test]
async fn local_models_status_reports_copy_and_bundled_fallback() {
    let root = tempfile::tempdir().unwrap();
    let copies = root.path().join("models");
    let bundled = root.path().join("bundled");
    std::fs::create_dir(&copies).unwrap();
    std::fs::create_dir(&bundled).unwrap();
    let model = "fixture.onnx";
    std::fs::write(bundled.join(model), b"valid").unwrap();
    std::fs::write(copies.join(model), b"bad").unwrap();
    let query = json!({"models":[{"id":"fixture","filename":model,"size":5}]});
    let paths = [bundled.clone()];
    let status = runtime::models::status_in(query.clone(), &copies, &paths)
        .await
        .unwrap();
    assert_eq!(
        status["fixture"],
        json!({"downloaded":false,"bytes":3,"bundled":true,"bundledBytes":5,"path":bundled.join(model)})
    );
    std::fs::write(copies.join(model), b"valid").unwrap();
    let status = runtime::models::status_in(query, &copies, &paths)
        .await
        .unwrap();
    assert_eq!(status["fixture"]["downloaded"], true);
    assert_eq!(status["fixture"]["path"], json!(copies.join(model)));
}

#[tokio::test]
async fn model_rpcs_reject_unsafe_filenames_before_writing() {
    let root = tempfile::tempdir().unwrap();
    for filename in [
        "../x.onnx",
        r"..\x.onnx",
        "C:x.onnx",
        "CON.onnx",
        "x.onnx:ads",
        "file.exe",
    ] {
        let query = json!({"models":[{"id":"fixture","filename":filename,"size":5}]});
        assert!(runtime::models::status_in(query, root.path(), &[])
            .await
            .is_err());
        assert!(runtime::models::rpc(
            "local_model_delete",
            json!({"filename":filename}),
            "https://example.com"
        )
        .await
        .is_err());
        assert!(runtime::models::rpc(
            "local_model_download",
            json!({"id":"fixture","filename":filename,"size":5,"sha256":"0".repeat(64),"urls":[]}),
            "https://example.com"
        )
        .await
        .is_err());
    }
}

#[tokio::test]
async fn detects_ollama_tags_and_local_gguf_independently() {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    let root = tempfile::tempdir().unwrap();
    std::fs::write(root.path().join("示例.GGUF"), b"gguf").unwrap();
    std::fs::write(root.path().join("readme.txt"), b"readme").unwrap();
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let endpoint = format!("http://{}/api/tags", listener.local_addr().unwrap());
    let server = tokio::spawn(async move {
        let (mut socket, _) = listener.accept().await.unwrap();
        let mut buf = [0; 1024];
        let n = socket.read(&mut buf).await.unwrap();
        assert!(buf[..n].starts_with(b"GET /api/tags "));
        let body = r#"{"models":[{"name":"test:latest"}]}"#;
        socket
            .write_all(
                format!(
                    "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                    body.len()
                )
                .as_bytes(),
            )
            .await
            .unwrap();
    });
    let roots = vec![root.path().to_owned()];
    let status = runtime::models::llm_in(&endpoint, roots.clone(), vec![])
        .await
        .unwrap();
    server.await.unwrap();
    assert_eq!(status["ollamaOnline"], true);
    assert_eq!(status["ollamaModels"], json!(["test:latest"]));
    assert_eq!(
        status["ggufFiles"],
        json!([{"name":"示例.GGUF","sizeBytes":4,"path":root.path().join("示例.GGUF")}])
    );
    let offline = runtime::models::llm_in(&endpoint, roots, vec![])
        .await
        .unwrap();
    assert_eq!(offline["ollamaOnline"], false);
    assert_eq!(offline["ggufFiles"], status["ggufFiles"]);
}

#[tokio::test]
async fn nas_model_chunks_resume_verify_and_replace() {
    use runtime::models::staged_chunk;
    let root = tempfile::tempdir().unwrap();
    let dir = root.path();
    let name = "test.onnx";
    let hash = format!("{:x}", Sha256::digest(b"hello"));
    let target = dir.join(name);
    std::fs::write(&target, b"previous version").unwrap();
    staged_chunk(dir, name, 5, &hash, Some(0), b"he")
        .await
        .unwrap();
    assert_eq!(
        staged_chunk(dir, name, 5, &hash, None, &[]).await.unwrap()["offset"],
        2
    );
    assert!(staged_chunk(dir, name, 5, &hash, Some(0), b"x")
        .await
        .is_err());
    assert!(staged_chunk(dir, name, 5, &hash, Some(2), b"123")
        .await
        .is_err());
    assert_eq!(std::fs::read(&target).unwrap(), b"previous version");
    assert_eq!(
        staged_chunk(dir, name, 5, &hash, None, &[]).await.unwrap()["offset"],
        0
    );
    staged_chunk(dir, name, 5, &hash, Some(0), b"he")
        .await
        .unwrap();
    let done = staged_chunk(dir, name, 5, &hash, Some(2), b"llo")
        .await
        .unwrap();
    assert_eq!(done["complete"], true);
    assert_eq!(std::fs::read(&target).unwrap(), b"hello");
}
