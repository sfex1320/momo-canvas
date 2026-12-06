# 既知六项失败修复说明

- 产品修改：src/core/agentRuntime/taskDisplayTitle.ts。展示输入容许旧任务缺少 data，读取用局部空对象；GIF/SVG/透明/放大/编辑等已有分支与有 data 时的标题保持一致。缺 data 的 imageGen 回到原“生成图片 · 目标摘要”。本次不改执行参数。
- scripts/test-agent-goal-known-stop-resume.mjs、scripts/test-agent-run-feed-delivery-view.mjs：runtime 新增 decideAgentRunCallLimit 抛错替身。该函数写授权，仍拒绝调用，没有把执行边界接到真实 runtime。
- scripts/test-agent-produced-group-video-frames.mjs：models 替身新导出 validateAgentImageTask，直接 re-export 真实只读模型校验；既有断言与生成/上传拒绝边界未动。
- scripts/test-agent-conversation-ui.mjs：只把内层 Error 文案引号改成单引号，修复外层 source 双引号字符串的语法。
- scripts/test-agent-image-count.mjs：根因是两套打包实例。inspectAgentTask 新引用 agentGenerationRequestCount，AST Proxy 落到 agentRuntimeFunction.dependencies 提供的实例，该实例使用其真实缺省 settingsStore；本用例的 p::gpt-image-2 模型卡仅注入局部 bundle，导致新预估路径误报模型失效。修复为局部 bundle 同时 export 原 callLimitEstimate.ts 的 agentGenerationRequestCount，再在 AST env 注入，让原 inspectAgentModel、validateAgentImageTask 和预估共同使用同一隔离设置。没有改产品 exactAgentModel、Bridge 或调用预估逻辑。

## 断言与检查

没有修改任何既有断言，没有降低精度或放开生成边界。补出的 5 个 mjs 语法检查（node --check）均退出 0；未由子智能体运行测试驱动、浏览器、构建或付费请求，六项 GREEN 和 test-agent-task-display-title.mjs 由 root 统一串行运行，退出码见总 README/汇总 JSON。root 已告知六项原始 RED 均退出 1。
