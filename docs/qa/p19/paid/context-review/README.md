# P19-paid 两项家族失败复核

只修改 `scripts/test-agent-goal-context-size.mjs` 和 `scripts/test-agent-image-edit-rework.mjs`。没有修改生产 `goalContext.ts`、`runtime.ts`、预算门、断言阈值或预期失败登记；没有运行整套回归或真实模型。

## 基线证据

实际工作区 HEAD 为 `cb04e1a891a8419b2ef7a37629688e2cf751ae0d`。`baseline-manifest.json` 保留修前目标测试、Runtime 和 goalContext 的 HEAD/current SHA：Git blob 使用 LF，工作树使用 CRLF，原始字节 SHA 因换行不同而不同；规范化 LF 后四项 SHA 相等，修前 `git diff` 为空。HEAD 原文件副本保存在本工作区 `work/build-cache/p19-paid/context-review/baseline/`。

隔离 helper 的唯一差异是 `agentRuntimeImportsSource()` 增补 `isAgentPaidImageTask` 导入，见 `helper-diff.txt`。本测试构造 Runtime AST 时不调用该函数，后段只使用未改变的 `withAgentSignatureMock`；因此与缺失动态模块加载边界无关。这里提供的是目标文件身份及原错误在当前依赖环境的复现，不是完整 HEAD 回归。

修前 `context-red.log` 为 14 通过 / 1 失败，退出 1；`rework-red.log` 为 15 通过 / 6 失败，退出 1。原家族报告未覆盖。

## 合成上下文构造

付费能力登记使真实观察内容增大。原用例把额外假 schema 固定为 11300 字、假目录固定为 16000 字，再补足至 70000 字；当前自然内容为 43088 字，合计 70388，导致填充长度为 -388，尚未进入生产压缩就触发测试构造错误。

修复只在原 70000 字夹具总预算内分配额外合成文本：假 schema 11138、假目录 15773、填充 1。真实目标、观察与完整证据均保留，固定压前 70000 与生产 60000 硬门不变；真实内容自身占满 70000 时用例仍明确失败。原断言未减少，另增加实际发送的原目标完整相等及完整证据可无损展开的检查。

最终 15/15，退出 0，见 `context-green.log`。合成请求实际为 70000 → 45907；真实 run5 仍为 63343 → 50289。60000 准许、60001 拒绝、中文停止说明及归档/篡改拒绝检查均通过。

## 图片返工隔离加载

HEAD 的测试从 Runtime 提取函数，在工作区根目录打包；函数中的 `import("./textRepairSources")` 因丢失原模块位置，运行时错误解析为 `scripts/textRepairSources`。该边界在 HEAD 已存在，对应六项原失败均为同一 `ERR_MODULE_NOT_FOUND`。

修复仅将此 Runtime AST 的动态导入映射到真实 `src/core/agentRuntime/textRepairSources.ts`，仍执行真实来源保护代码，不用空桩、删除断言或制造夹具。原 21 项全部执行并通过，退出 0，network=0，见 `rework-green.log`。

`summary.json` 汇总命令退出码、全部实测值和生产文件不变 SHA；两测试 `git diff --check` 退出 0。