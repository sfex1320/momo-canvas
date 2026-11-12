# Codex 严格规划输出核验

本轮没有修改 `src/core/services/codexOutputSchema.ts`。真实 `agentPlanJsonSchema` 对放大任务提供两个互斥分支：`target` 分支不包含 `factor`，`factor` 分支不包含 `target`；严格适配保持这一结构，还原时按原必填键选择分支。未复现 `target:'4k'` 被转换丢失，因此没有为假设问题增加生产改动。

新增 `scripts/test-agent-goalrun-strict-schema.mjs`，实际运行规划 Schema → 严格适配 → 响应还原 → 规划及资源校验，并经过真实 `chatStream` 的离线 Codex 端口。覆盖 4k/8k/16k、自定义长边、印刷尺寸、两种倍率、可选 null 删除、必填 null 拒绝、混合尺寸字段与歧义响应拒绝。15 项通过，退出 0；真实网络及原生模型调用均为 0。完整结果见 `strict-summary.json`。

`scripts/test-codex-strict-required.mjs` 首跑退出 1：7 项通过，2 项精确键检查失败。两处旧人工响应没有补齐已存在的 `modelId`、`imageModelId`、`modelFocus` 可选字段，严格传输要求这些字段显式为 null。修复只在两处人工响应中补这三个 null，保留所有原断言，包括严格字段集合精确相等、还原后原业务对象精确相等和原本地校验。复跑 9 项全部通过，退出 0。这是更新测试输入以符合当前 Schema，没有放宽断言。

`scripts/test-codex-strict-adapter.mjs` 退出 1，原因是当前工作区缺少 `work/agent-runs/20261103-codex-runtime/fixtures/codex-run-unlanded-append.json`。没有制造历史夹具或读取外部工作区。主仓需在原夹具可用时补跑该项；本新增测试不依赖历史运行目录。

所有临时文件、进程 TEMP/TMP/TMPDIR 均在本工作区 `work/build-cache/p19-goalrun/strict`，未启动真实服务、未监听端口、未提交或推送。
