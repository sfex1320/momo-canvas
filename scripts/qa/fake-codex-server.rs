// 无网络的 app-server 替身；由真实 Rust 桥接启动，用于验证会话复用与协议边界。
use std::io::{self, BufRead};
fn string_field(line: &str, key: &str) -> String {
    line.split(&format!("\"{key}\":\"")).nth(1).unwrap_or("").split('"').next().unwrap_or("").into()
}
fn main() {
    let mut thread = String::new();
    let mut ephemeral = false;
    for line in io::stdin().lock().lines().map_while(Result::ok) {
        let id = line.split("\"id\":").nth(1).unwrap_or("0").split(|c: char| !c.is_ascii_digit()).next().unwrap_or("0");
        let method = string_field(&line,"method");
        let result = match method.as_str() {
            "initialize" => "{}".into(),
            "account/read" => r#"{"account":{"type":"chatgpt"}}"#.into(),
            "thread/start" => { ephemeral=line.contains("\"ephemeral\":true"); thread=format!("qa-{}",std::process::id()); format!(r#"{{"thread":{{"id":"{thread}"}}}}"#) },
            "thread/resume" => { thread=string_field(&line,"threadId"); format!(r#"{{"thread":{{"id":"{thread}"}}}}"#) },
            "turn/start" => {
                println!(r#"{{"id":{id},"result":{{"turn":{{"id":"turn-1"}}}}}}"#);
                let storage=if ephemeral {"ephemeral"}else{"persistent"};
                println!(r#"{{"method":"item/completed","params":{{"threadId":"{thread}","item":{{"type":"agentMessage","text":"{storage}:{thread}"}}}}}}"#);
                println!(r#"{{"method":"turn/completed","params":{{"threadId":"{thread}","turn":{{"status":"completed"}}}}}}"#);
                continue;
            },
            "account/rateLimits/read" => "{}".into(),
            _ => continue,
        };
        println!(r#"{{"id":{id},"result":{result}}}"#);
    }
}
