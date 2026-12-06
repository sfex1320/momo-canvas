# 直达模板离线测试实施记录

- 新增 `scripts/test-agent-run-preset.mjs`。未运行测试、构建或预检，统一交父智能体串行执行。
- 参数和执行对象来自 `src/core/assistantPreset.ts` 的真实导出；通过生产 `executeCapability` 注册和执行；浏览器中使用真实附件绑定、画布 store、手动模板创建、表情拆分、本地配字、`inspectAgentCreativePreset` 与创意模板检查。
- `runFlow` / `runCanvasTaskNode` 为唯一计算替身。替身记录节点和提交次数，调用生产传入的严格检查与 `beforeSubmit`，返回合成 PNG；没有真实模型、网络、GPU、OCR 或 ComfyUI。放大和矢量只验证创建本地节点和禁止计算边界，不冒称原生执行通过。
- 覆盖参数/schema、按需提示词、API 一次确认、API 预算拦截、Codex 无确认和 API 预算豁免、透明 9 格配字、纯色 16 格去底（绿色参考改用品红）、普通四宫格、历史图不当附件、多图/伪造附件拒绝、取消/删除/切板/改原图后的迟到响应、透明检查失败。
- `agentSystemForTurn` 通过 TypeScript AST 抽取纯常量及构造函数，只证明规则和按需注入范围；其字符数含目录替身，不能当实际完整系统提示词大小。真实路由与一次对话调用由另一路 `test-agent-routing.mjs` 验证。
- 成功调用数证据为本测试真实观察到的图像边界调用 1 次；能力测试本身对话调用为 0。没有伪造一次对话记录。

建议运行（父智能体统一驱动）：

```powershell
$env:TEMP = 'G:\Project\momo-wt\stk2-a1\work\build-cache\stk2-a1'
$env:TMP = $env:TEMP
$env:TMPDIR = $env:TEMP
$env:MOMO_QA_PORT = '3020'
$env:MOMO_QA_PORT_END = '3039'
$env:MOMO_QA_CACHE = 'G:\Project\momo-wt\stk2-a1\work\build-cache\stk2-a1\run-preset'
$env:MOMO_QA_EVIDENCE = 'G:\Project\momo-wt\stk2-a1\docs\qa\stk\stk2-a1\run-preset'
node scripts/run-p13-integ.mjs --normal test-agent-run-preset.mjs
```

输出 `summary.json` 包含每项状态、失败堆栈、实际调用次数、规则检查行、结构和端口外请求；所有截图由负责 UI 的父智能体测试提供。
