//! 同一桥模块的隔离协议探针；不启动/终止用户的 MOMO。
#[path = "../../../src-tauri/src/photoshop_bridge_server.rs"]
mod photoshop_bridge_server;
fn main() {
    let root = std::env::args_os()
        .nth(1)
        .map(std::path::PathBuf::from)
        .expect("需要明确测试目录");
    let info = photoshop_bridge_server::start(root).expect("桥启动失败");
    println!("{}", serde_json::to_string(&info).unwrap());
    let mut input = String::new();
    let _ = std::io::stdin().read_line(&mut input);
    photoshop_bridge_server::stop();
}
