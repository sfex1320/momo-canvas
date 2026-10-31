# Photoshop ps/v1 隔离探针

本探针编译 `src-tauri/src/photoshop_bridge_server.rs` 的同一真实环回服务，不启动或关闭用户的 MOMO。启动参数是明确的测试目录；输出只含服务地址、能力和连接描述路径，不输出令牌。服务等待 stdin 换行后退出并删除 connection.json。

`cargo build --offline --manifest-path integrations/photoshop-bridge-probe/Cargo.toml --target-dir C:/Users/96311/AppData/Local/MOMO/photoshop-bridge-probe-target`

只支持真实素材 `asset-reference` 往返探针，不执行绘画或分割。PS 插件必须通过用户文件选择读取测试目录 connection.json。独立 exe 测试不代表 MOMO 原生 GUI 或 Photoshop UXP 网络验收通过。具体实现和剩余执行器接入见 Photoshop 插件工程 `docs/evidence/momo-bridge-report.md`。
