# P3 修正计划

按 writing-plans、test-driven-development 执行；本轮用户要求直接实施、不委派、不提交，仅在指定白名单修改。

- [x] 保存源码、Git 状态、样例哈希和全部命令基线。旧 Cargo 样例测试显式跳过，Node 样例写入重定向到本目录，保护既有证据。
- [ ] 三份残留清单和 SHA256 已核对一致；递归删除被执行策略拦截，未绕过，目录保留。
- [x] 先更新测试并确认路径传输断言失败，再实现二进制临时文件、Rust 有界读取和 finally 清理。
- [x] 样例测试改为 ignore；普通测试使用独立 temp_dir 子目录并通过 RAII 清理。
- [x] 重跑七条命令及完整 cargo test，比较 Git 状态、保护文件哈希和本轮实际差异，记录结果。七条通过；完整 Cargo 有5项范围外失败，见 README。

接口：Photoshop 命令接收 png_path、layer_info_path、out_path、dpi；RGB 命令接收 png_path、out_path、dpi。PNG 和 Layr 各限 512 MiB，保持原导出函数与格式。
