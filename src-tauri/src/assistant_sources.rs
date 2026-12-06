use serde_json::{json, Value};
use std::{net::{Ipv4Addr, SocketAddr, ToSocketAddrs}, time::Duration};

#[tauri::command]
pub async fn assistant_read_path(path: String, request_id: String) -> Result<Value, String> {
    #[cfg(windows)]
    {
        let (name, text) = crate::comfy_local_read::read_assistant_local_input(path, request_id).await?;
        Ok(json!({ "name": name, "text": text }))
    }
    #[cfg(not(windows))]
    {
        let _ = (path, request_id);
        Err("请把文件或目录直接拖入创作助手".into())
    }
}

fn global_ipv4(ip: Ipv4Addr) -> bool {
    let [a, b, c, _] = ip.octets();
    !(matches!(a, 0 | 10 | 127 | 224..=255)
        || (a == 100 && matches!(b, 64..=127)) || (a == 169 && b == 254)
        || (a == 172 && matches!(b, 16..=31)) || (a == 192 && (matches!(b, 0 | 168) || b == 88 && c == 99))
        || (a == 198 && matches!(b, 18 | 19 | 51)) || (a == 203 && b == 0 && c == 113))
}

fn web_url(value: &str) -> Result<reqwest::Url, String> {
    let url = reqwest::Url::parse(value).map_err(|_| "请输入可公开访问的 HTTPS 链接")?;
    let host = url.host_str().unwrap_or_default();
    let valid_domain = !host.starts_with('[') && host.parse::<Ipv4Addr>().is_err();
    // Reject IP literals so the validated DNS lookup cannot be skipped by the HTTP client.
    if url.scheme() != "https" || url.port().is_some() || !url.username().is_empty() || url.password().is_some() || !valid_domain {
        return Err("请输入可公开访问的 HTTPS 链接".into());
    }
    if !host.contains('.') || host.ends_with(".local") || host.ends_with(".localhost") || url.query_pairs().any(|(key, _)| {
        let key = key.to_ascii_lowercase();
        ["key", "token", "secret", "signature", "password", "auth"].iter().any(|&part| key.contains(part))
    }) { return Err("请输入可公开访问的 HTTPS 链接".into()); }
    Ok(url)
}

async fn resolve_host(host: String) -> Result<Vec<SocketAddr>, String> {
    let lookup = tauri::async_runtime::spawn_blocking(move || {
        (host.as_str(), 443).to_socket_addrs().map(|values| values.filter(SocketAddr::is_ipv4).collect::<Vec<_>>())
    });
    let addresses = lookup.await.map_err(|_| "无法核验网页地址")?.map_err(|_| "无法解析网页地址")?;
    if addresses.is_empty() || addresses.iter().any(|addr| !matches!(addr, SocketAddr::V4(v4) if global_ipv4(*v4.ip()))) {
        return Err("网页未解析到可直连的公网地址。可粘贴正文，或用已接入的浏览器工具读取。".into());
    }
    Ok(addresses)
}

async fn read_web(mut url: reqwest::Url) -> Result<Value, String> {
    const LIMIT: usize = 1024 * 1024;
    for _ in 0..=3 {
        let host = url.host_str().ok_or("网页地址无效")?.to_owned();
        let addresses = resolve_host(host.clone()).await?;
        let client = reqwest::Client::builder().no_proxy().redirect(reqwest::redirect::Policy::none())
            .resolve_to_addrs(&host, &addresses).build().map_err(|_| "无法建立网页读取连接")?;
        let mut response = client.get(url.clone()).header(reqwest::header::ACCEPT, "text/html,text/plain,text/markdown,application/json")
            .send().await.map_err(|_| "网页读取失败，请检查网络和网页访问权限")?;
        if response.status().is_redirection() {
            let location = response.headers().get(reqwest::header::LOCATION).and_then(|value| value.to_str().ok()).ok_or("网页跳转地址无效")?;
            let joined = url.join(location).map_err(|_| "网页跳转地址无效")?;
            url = web_url(joined.as_str())?;
            continue;
        }
        let content_type = response.headers().get(reqwest::header::CONTENT_TYPE).and_then(|value| value.to_str().ok()).unwrap_or("").to_owned();
        if !response.status().is_success() || !(content_type.starts_with("text/") || content_type.starts_with("application/json")) {
            return Err("网页需要登录或未返回可读取的文本，请改为拖入资料文件".into());
        }
        let mut bytes = Vec::new();
        while bytes.len() < LIMIT {
            let Some(chunk) = response.chunk().await.map_err(|_| "读取网页正文失败")? else { break; };
            bytes.extend_from_slice(&chunk[..chunk.len().min(LIMIT - bytes.len())]);
        }
        return Ok(json!({"contentType": content_type, "text": String::from_utf8_lossy(&bytes)}));
    }
    Err("网页跳转次数过多".into())
}

#[tauri::command]
pub async fn assistant_read_web(url: String) -> Result<Value, String> {
    if url.len() > 2048 { return Err("网页地址过长".into()); }
    let url = web_url(&url)?;
    tokio::time::timeout(Duration::from_secs(12), read_web(url)).await.map_err(|_| "读取网页超时".to_owned())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn assistant_web_rejects_private_address_literals_and_credential_parameters() {
        for denied in ["https://127.0.0.1/", "https://0x7f000001/", "https://[::1]/", "https://example.com/?token=hidden", "https://device.local/", "file:///G:/work/test.txt"] {
            assert!(web_url(denied).is_err(), "address unexpectedly accepted: {denied}");
        }
        assert!(web_url("https://example.com/article").is_ok());
        assert!(!global_ipv4(Ipv4Addr::new(169, 254, 169, 254)));
        assert!(!global_ipv4(Ipv4Addr::new(192, 168, 0, 1)));
    }

    #[cfg(windows)]
    #[test]
    fn assistant_reads_a_file_and_its_directory_through_native_handles() {
        let root = std::env::temp_dir().join(format!("momo-assistant-input-{}", std::process::id()));
        std::fs::create_dir(&root).unwrap();
        let text = root.join("analysis.txt");
        std::fs::write(&text, "验收镜头：海面与落日").unwrap();
        let (name, body) = tauri::async_runtime::block_on(crate::comfy_local_read::read_assistant_local_input(text.to_string_lossy().into_owned(), "assistant-input-file".into())).unwrap();
        assert_eq!(name, "analysis.txt");
        assert_eq!(body, "验收镜头：海面与落日");
        let (_, listing) = tauri::async_runtime::block_on(crate::comfy_local_read::read_assistant_local_input(root.to_string_lossy().into_owned(), "assistant-input-dir".into())).unwrap();
        assert!(listing.contains("analysis.txt"));
        assert!(listing.contains("海面与落日"));
        std::fs::remove_file(text).unwrap();
        std::fs::remove_dir(root).unwrap();
    }
}
