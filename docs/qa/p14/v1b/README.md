# P14-V1b：结构化 Worker 释放测试

更新 completion-runtime 测试以匹配按原图复用常驻 Worker 的语义：三个候选释放后，检查主线程检查点与忙碌 Worker 均为零、同一原图只保留一个 Worker，并检查缓存估算总字节不超过上限；原有收尾、取消、无效结果、数量上限和逐字节一致性断言保持不变。

Worker 消息协议没有暴露拟合会话数量，也没有释放确认；测试仅能确认三个候选的释放消息已发出，不能直接断言 Worker 内会话数为零。客户端已有图片级私有淘汰函数 `discard`，但没有公开的图片级淘汰 API；测试通过 Vite 的临时测试专用导出调用该现有函数，验证 Worker 终止，Worker 和图片数量及 Worker、输入缓存字节归零，没有修改产品接口。空检查点数组本身在字节估算中占 32 字节，因此淘汰后的 `totalBytes` 为 32，而非零；释放后的 Worker 字节数采用最近一次完成时的统计。

使用主仓、QA 端口 1550 及 G 盘临时目录验证：

- `node scripts/test-vector-completion-runtime.mjs`：退出码 0。释放后为 1 个空闲 Worker、0 个检查点，缓存估算 476874 / 1073741824 字节；淘汰后 Worker 和图片数均为 0。
- `node scripts/test-vector-structured-client.mjs`：退出码 0。
- `node scripts/test-vector-structured-checkpoint.mjs`：退出码 0。
