# P10c1 核心像素性能

本轮只处理核心层，保留初始工作树中的 P10a、P10b 及其他已接受修改。初始状态见 initial-status.txt，原有核心差异见 initial-core.diff。

实施顺序：先完成 3840×2160 总稿、10 件、同尺寸透明 PNG 模型桩的改前测量；复用现有纯函数加入 module Worker、两槽任务池、总稿 LRU 和批次持有；统一字节安全的图片读取；执行逐字节、取消、回退与完整指定回归。

没有修改 UI、Rust、Python 或 AGENTS.md，没有发真实模型请求、启动或重启 MOMO、提交或推送。

用户指定的相邻临时目录不在当前会话可写根内，实际 TEMP/TMP/TMPDIR 使用 G:/Project/momo-wt/p10c-core/work/build-cache/p10c1；Vite 配置使用 runner 加载，避免向指向主仓的 node_modules junction 写缓存。

性能原始数据见 core-perf-before.json、core-perf-after.json 和对应日志。最终回归清单见 regressions.json；缺失夹具或环境阻塞保留非零退出码，不伪装通过。
