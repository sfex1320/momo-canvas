#![allow(dead_code)]
#[path = "../src-tauri/src/mcp_local_http.rs"]
mod protocol;

use protocol::LocalServer;
use serde_json::{json, Value};
use std::{
    io::{Read, Write},
    net::{Shutdown, TcpListener, TcpStream},
    thread,
    time::{Duration, Instant},
};
const TOKEN: &str = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

fn request(
    port: u16,
    method: &str,
    path: &str,
    body: &str,
    extra: &[(&str, String)],
) -> (u16, Option<Value>) {
    let mut headers = vec![
        ("Host", format!("127.0.0.1:{port}")),
        ("Authorization", format!("Bearer {TOKEN}")),
        ("Content-Type", "application/json".into()),
        ("Content-Length", body.len().to_string()),
    ];
    for (name, value) in extra {
        headers.retain(|(n, _)| !n.eq_ignore_ascii_case(name));
        headers.push((name, value.clone()));
    }
    let mut text = format!("{method} {path} HTTP/1.1\r\n");
    for (name, value) in headers {
        text.push_str(&format!("{name}: {value}\r\n"));
    }
    text.push_str("\r\n");
    text.push_str(body);
    raw_request(port, &text)
}
fn raw_request(port: u16, text: &str) -> (u16, Option<Value>) {
    let mut stream = TcpStream::connect(("127.0.0.1", port)).unwrap();
    stream
        .set_read_timeout(Some(Duration::from_secs(20)))
        .unwrap();
    stream.write_all(text.as_bytes()).unwrap();
    let mut response = String::new();
    let read = stream.read_to_string(&mut response);
    assert!(!response.is_empty(), "HTTP 未返回响应：{read:?}");
    let (head, text) = response.split_once("\r\n\r\n").unwrap();
    let status = head.split_whitespace().nth(1).unwrap().parse().unwrap();
    (
        status,
        if text.is_empty() {
            None
        } else {
            Some(serde_json::from_str(text).unwrap())
        },
    )
}
fn rpc(port: u16, id: Value, method: &str, params: Value) -> Value {
    let (status, value) = request(
        port,
        "POST",
        "/mcp",
        &json!({"jsonrpc":"2.0", "id":id,"method":method,"params":params}).to_string(),
        &[],
    );
    assert_eq!(status, 200);
    value.unwrap()
}
fn tool() -> Value {
    json!({"name":"momo.read", "description":"读取画布", "inputSchema":{"type":"object"}})
}
fn wait_call(server: &LocalServer) -> protocol::Call {
    let limit = Instant::now() + Duration::from_secs(2);
    loop {
        let calls = server.poll();
        if !calls.is_empty() {
            return calls.into_iter().next().unwrap();
        }
        assert!(Instant::now() < limit);
        thread::sleep(Duration::from_millis(10));
    }
}

#[test]
fn initialize_negotiates_supported_versions_and_returns_correct_id() {
    let server = LocalServer::start(0, TOKEN.into()).unwrap();
    let port = server.info().port;
    for version in ["2025-06-18", "2025-11-25"] {
        let reply = rpc(
            port,
            json!(12),
            "initialize",
            json!({"protocolVersion":version,"capabilities":{},"clientInfo":{"name":"测试","version":"1"}}),
        );
        assert_eq!(reply["id"], 12);
        assert_eq!(reply["result"]["protocolVersion"], version);
        assert_eq!(
            reply["result"]["capabilities"]["tools"]["listChanged"],
            false
        );
    }
    assert_eq!(
        rpc(
            port,
            json!("old"),
            "initialize",
            json!({"protocolVersion":"2025-03-26"})
        )["result"]["protocolVersion"],
        "2025-11-25"
    );
    assert_eq!(
        request(
            port,
            "POST",
            "/mcp",
            &json!({"jsonrpc":"2.0","id":1,"method":"ping"}).to_string(),
            &[("MCP-Protocol-Version", "2025-03-26".into())]
        )
        .0,
        400
    );
    assert_eq!(
        rpc(
            port,
            json!("legacy"),
            "initialize",
            json!({"protocolVersion":"unknown"})
        )["result"]["protocolVersion"],
        "2025-11-25"
    );
    assert_eq!(
        rpc(port, json!("ping"), "ping", json!({}))["result"],
        json!({})
    );
    assert_eq!(
        request(
            port,
            "POST",
            "/mcp",
            &json!({"jsonrpc":"2.0","method":"notifications/initialized"}).to_string(),
            &[]
        ),
        (202, None)
    );
    assert_eq!(request(port, "GET", "/mcp", "", &[]).0, 405);
}

#[test]
fn security_rejects_forged_hosts_origins_and_tokens() {
    let server = LocalServer::start(0, TOKEN.into()).unwrap();
    let port = server.info().port;
    let body = json!({"jsonrpc":"2.0","id":1,"method":"ping"}).to_string();
    for value in ["Bearer wrong", "", "Basic abc"] {
        assert_eq!(
            request(
                port,
                "POST",
                "/mcp",
                &body,
                &[("Authorization", value.into())]
            )
            .0,
            401
        )
    }
    for value in [
        "evil.example",
        "127.0.0.1:1",
        "localhost.evil:39881",
        "127.0.0.1:39881@evil",
    ] {
        assert_eq!(
            request(port, "POST", "/mcp", &body, &[("Host", value.into())]).0,
            403
        )
    }
    for value in [
        "https://evil.example",
        "null",
        "http://localhost.evil:3000",
        "http://localhost:3000/path",
        "file://localhost",
        "http://[localhost]:3000",
        "http://[127.0.0.1]:3000",
    ] {
        assert_eq!(
            request(port, "POST", "/mcp", &body, &[("Origin", value.into())]).0,
            403
        )
    }
    for value in [
        "http://localhost:3000",
        "https://127.0.0.1",
        "http://[::1]:3000",
    ] {
        assert_eq!(
            request(port, "POST", "/mcp", &body, &[("Origin", value.into())]).0,
            200
        )
    }
    assert_eq!(
        request(
            port,
            "POST",
            "/mcp",
            &body,
            &[("Host", format!("localhost:{port}"))]
        )
        .0,
        200
    );
    assert_eq!(
        request(
            port,
            "POST",
            "/mcp",
            &body,
            &[("MCP-Protocol-Version", "unknown".into())]
        )
        .0,
        400
    );
}

#[test]
fn rpc_tool_roundtrip_preserves_calltoolresult_and_rejects_unknown_tools() {
    let server = LocalServer::start(0, TOKEN.into()).unwrap();
    let port = server.info().port;
    assert!(rpc(
        port,
        json!(1),
        "tools/call",
        json!({"name":"momo.read","arguments":{}})
    )["error"]
        .is_object());
    server.publish(vec![tool()]).unwrap();
    assert!(!server.info().worker_ready);
    server.poll();
    assert!(server.info().worker_ready);
    assert_eq!(
        rpc(port, json!(2), "tools/list", json!({}))["result"]["tools"],
        json!([tool()])
    );
    assert_eq!(
        rpc(port, json!(3), "tools/call", json!({"name":"missing"}))["error"]["code"],
        -32602
    );
    assert_eq!(
        rpc(port, json!(4), "no_such_method", json!({}))["error"]["code"],
        -32601
    );
    assert_eq!(
        rpc(
            port,
            json!(5),
            "tools/call",
            json!({"name":"momo.read","arguments":[]})
        )["error"]["code"],
        -32602
    );
    let client = thread::spawn(move || {
        rpc(
            port,
            json!("call-1"),
            "tools/call",
            json!({"name":"momo.read","arguments":{"nodeId":"n1"}}),
        )
    });
    let call = wait_call(&server);
    assert_eq!(call.name, "momo.read");
    assert_eq!(call.arguments, json!({"nodeId":"n1"}));
    assert!(server.poll().is_empty());
    let result = json!({"content":[{"type":"text","text":"完成"}],"structuredContent":{"nodeId":"n1"},"isError":false});
    assert!(server.complete(&call.id, result.clone()));
    assert!(!server.complete(&call.id, result.clone()));
    assert_eq!(
        client.join().unwrap(),
        json!({"jsonrpc":"2.0","id":"call-1","result":result})
    );
}

#[test]
fn malformed_http_is_bounded_and_never_queues_calls() {
    let server = LocalServer::start(0, TOKEN.into()).unwrap();
    let port = server.info().port;
    assert_eq!(
        request(
            port,
            "POST",
            "/mcp",
            "{}",
            &[("Content-Length", "1048577".into())]
        )
        .0,
        413
    );
    assert_eq!(
        request(
            port,
            "POST",
            "/mcp",
            "{}",
            &[("Content-Length", "nope".into())]
        )
        .0,
        400
    );
    assert_eq!(
        request(
            port,
            "POST",
            "/mcp",
            "{}",
            &[("Transfer-Encoding", "chunked".into())]
        )
        .0,
        400
    );
    let invalid = request(port, "POST", "/mcp", "{", &[]);
    assert_eq!(invalid.1.unwrap()["error"]["code"], -32700);
    let wrong = rpc(port, json!("invalid"), "tools/call", json!({}));
    assert_eq!(wrong["id"], "invalid");
    let reply = request(
        port,
        "POST",
        "/mcp",
        &json!({"jsonrpc":"2.0","id":true,"method":"ping"}).to_string(),
        &[],
    )
    .1
    .unwrap();
    assert!(reply["id"].is_null());
    assert_eq!(reply["error"]["code"], -32600);
    assert!(server.poll().is_empty());
}

#[test]
fn concurrency_is_bounded_and_stopping_releases_listener_and_stalled_sockets() {
    let mut server = LocalServer::start(0, TOKEN.into()).unwrap();
    let port = server.info().port;
    let mut sockets = Vec::new();
    for _ in 0..16 {
        let socket = TcpStream::connect(("127.0.0.1", port)).unwrap();
        sockets.push(socket);
        thread::sleep(Duration::from_millis(15));
    }
    assert_eq!(request(port, "POST", "/mcp", "{}", &[]).0, 503);
    let start = Instant::now();
    server.stop();
    assert!(start.elapsed() < Duration::from_secs(1));
    let listener = TcpListener::bind(("127.0.0.1", port)).unwrap();
    drop(listener);
    for mut socket in sockets {
        socket
            .set_read_timeout(Some(Duration::from_secs(1)))
            .unwrap();
        let mut b = [0];
        assert_eq!(socket.read(&mut b).unwrap_or(0), 0);
        let _ = socket.shutdown(Shutdown::Both);
    }
}

#[test]
fn heartbeat_expiry_refuses_execution_and_stop_clears_pending() {
    let mut server = LocalServer::start(0, TOKEN.into()).unwrap();
    let port = server.info().port;
    server.publish(vec![tool()]).unwrap();
    server.poll();
    thread::sleep(Duration::from_millis(5100));
    assert!(!server.info().worker_ready);
    let reply = rpc(port, json!(1), "tools/call", json!({"name":"momo.read"}));
    assert!(reply["error"].is_object());
    assert!(server.poll().is_empty());
    let client = thread::spawn(move || {
        let mut stream = TcpStream::connect(("127.0.0.1", port)).unwrap();
        let body =
            json!({"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"momo.read"}})
                .to_string();
        stream.write_all(format!("POST /mcp HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nAuthorization: Bearer {TOKEN}\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{body}",body.len()).as_bytes()).unwrap();
        let mut result = Vec::new();
        let _ = stream.read_to_end(&mut result);
    });
    let call = wait_call(&server);
    server.stop();
    assert!(!server.complete(&call.id, json!({"content":[]})));
    client.join().unwrap();
}

#[test]
fn timeout_discards_unclaimed_call_and_never_executes_after_reconnect() {
    let server = LocalServer::start(0, TOKEN.into()).unwrap();
    let port = server.info().port;
    server.publish(vec![tool()]).unwrap();
    server.poll();
    let client =
        thread::spawn(move || rpc(port, json!(44), "tools/call", json!({"name":"momo.read"})));
    // 不领取，让请求超时；心跳过期也必须清队列。
    let reply = client.join().unwrap();
    assert_eq!(reply["id"], 44);
    assert!(reply["error"].is_object());
    assert!(server.poll().is_empty());
}

#[test]
fn response_deadline_rejects_late_complete_even_with_healthy_heartbeat() {
    let server = LocalServer::start(0, TOKEN.into()).unwrap();
    let port = server.info().port;
    server.publish(vec![tool()]).unwrap();
    server.poll();
    let client =
        thread::spawn(move || rpc(port, json!(45), "tools/call", json!({"name":"momo.read"})));
    let call = wait_call(&server);
    let limit = Instant::now() + Duration::from_millis(15_200);
    while Instant::now() < limit {
        server.poll();
        thread::sleep(Duration::from_millis(300));
    }
    let reply = client.join().unwrap();
    assert_eq!(reply["id"], 45);
    assert_eq!(reply["error"]["code"], -32000);
    assert!(server.poll().is_empty());
    assert!(!server.complete(&call.id, json!({"content":[]})));
}

#[test]
fn descriptor_reuses_system_random_token_without_silent_repair() {
    let directory = std::env::temp_dir().join(format!(
        "momo-local-mcp-descriptor-{}",
        protocol::random_token().unwrap()
    ));
    let path = directory.join("local-mcp.json");
    let token = protocol::load_token(&path).unwrap();
    assert_eq!(token.len(), 64);
    assert_ne!(token, TOKEN);
    protocol::save_descriptor(&path, 39881, &token).unwrap();
    assert_eq!(protocol::load_token(&path).unwrap(), token);
    protocol::save_descriptor(&path, 39882, &token).unwrap();
    assert_eq!(protocol::load_token(&path).unwrap(), token);
    let stored: Value = serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
    assert_eq!(stored["port"], 39882);
    std::fs::write(&path, "{invalid}").unwrap();
    assert!(protocol::load_token(&path).is_err());
    std::fs::remove_dir_all(directory).unwrap();
}

#[test]
fn ambiguous_and_oversized_headers_fail_before_tool_dispatch() {
    let server = LocalServer::start(0, TOKEN.into()).unwrap();
    let port = server.info().port;
    server.publish(vec![tool()]).unwrap();
    server.poll();
    let body =
        json!({"jsonrpc":"2.0","id":"h","method":"tools/call","params":{"name":"momo.read"}})
            .to_string();
    assert_eq!(
        request(
            port,
            "POST",
            "/mcp",
            &body,
            &[(
                "Content-Length",
                format!("{}\r\nContent-Length: {}", body.len(), body.len())
            )]
        )
        .0,
        400
    );
    assert_eq!(
        request(
            port,
            "POST",
            "/mcp",
            &body,
            &[(
                "Authorization",
                format!("Bearer {TOKEN}\r\nAuthorization: Bearer {TOKEN}")
            )]
        )
        .0,
        400
    );
    assert_eq!(
        request(
            port,
            "POST",
            "/mcp",
            &body,
            &[("X-Large", "x".repeat(17 * 1024))]
        )
        .0,
        431
    );
    let missing=format!("POST /mcp HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nAuthorization: Bearer {TOKEN}\r\nContent-Type: application/json\r\n\r\n{body}");
    assert_eq!(raw_request(port, &missing).0, 411);
    assert!(server.poll().is_empty());
    let notification =
        json!({"jsonrpc":"2.0","method":"tools/call","params":{"name":"momo.read"}}).to_string();
    assert_eq!(
        request(port, "POST", "/mcp", &notification, &[]),
        (202, None)
    );
    assert!(server.poll().is_empty());
}

#[test]
fn restarting_same_port_cannot_complete_a_new_call_with_an_old_id() {
    let mut old = LocalServer::start(0, TOKEN.into()).unwrap();
    let port = old.info().port;
    old.publish(vec![tool()]).unwrap();
    old.poll();
    let old_client =
        thread::spawn(move || rpc(port, json!(1), "tools/call", json!({"name":"momo.read"})));
    let old_call = wait_call(&old);
    old.complete(&old_call.id, json!({"content":[]}));
    old_client.join().unwrap();
    old.stop();
    let new = LocalServer::start(port, TOKEN.into()).unwrap();
    new.publish(vec![tool()]).unwrap();
    new.poll();
    let new_client =
        thread::spawn(move || rpc(port, json!(2), "tools/call", json!({"name":"momo.read"})));
    let new_call = wait_call(&new);
    assert_ne!(old_call.id, new_call.id);
    assert!(!new.complete(&old_call.id, json!({"content":[]})));
    assert!(new.complete(&new_call.id, json!({"content":[],"isError":true})));
    assert_eq!(new_client.join().unwrap()["result"]["isError"], true);
}

#[test]
fn polled_call_expires_before_a_stale_frontend_can_handle_it() {
    let server = LocalServer::start(0, TOKEN.into()).unwrap();
    let port = server.info().port;
    server.publish(vec![tool()]).unwrap();
    server.poll();
    let client =
        thread::spawn(move || rpc(port, json!(91), "tools/call", json!({"name":"momo.read"})));
    let call = wait_call(&server);
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_millis() as u64;
    assert!(
        call.expires_at > now && call.expires_at <= now + 5000,
        "领取有效期须在未来且不超过心跳期限"
    );
    thread::sleep(Duration::from_millis(5100));
    assert!(!server.complete(&call.id, json!({"content":[]})));
    assert!(client.join().unwrap()["error"].is_object());
}
