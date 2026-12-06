# stk3-w：表情包外观要求与一次参数纠正

基线：`a64fcfb6`。只在本工作区修改；未调用外部编码服务，未提交、推送、修改 Rust 或其他 worker 的文件。

## 实现

- `src/core/assistantPreset.ts`：角色外观与改动要求的建议预算为 160 字，画风 60 字，动作每格 40 字。合理的长主体先检查完整原文，再确定性去重和收束；12,000 字为滥用保护上限。动物要求也从本轮原话识别，并用于生成与完成复验的同一份主体描述。
- `src/core/stickerPresets.ts`：共享长度与安全校验；复用 `mediaPromptRules`，拒绝图片编码、控制字符和内部执行用语，不能通过截断把违规尾部放行。模板尊重保留/去除外观的要求，取消固定保留配饰；动物加入自然身体结构、不拟人化、爪不当手的约束；人物仍保持未要求修改的脸型、发型和服装配色。提示词最多 1,200 字，必要时先整理动作修饰语，再整理主体重复约束和尾部。
- `src/core/agentRuntime/derivedCapabilities/creativePreset.ts`：同步共享校验、主体元数据、规划说明与配字说明，避免下游再按 30/40 字拒绝。
- `src/core/agentEngine.ts`：仅尚未执行的 `canvas.run_preset` 参数校验失败进入原有纠错回路；与格式纠错合计一次。保持本轮会话与取消信号，不另建生成路径；已经选定的功能不可改成其他功能，漏填/无效功能可补选。仍失败用中文说明具体问题和改法，原错误只保留在详细记录。执行失败、取消、预算拦截仍结束本轮。
- 两处工具说明允许按用户指定风格拟不超过 6 字的短配字，用户原字逐字保留；仍由本机配字。使用说明补充去掉配饰、不拟人化和拟声词等用法。

没有新增独立异步执行入口，`test-run-task-coverage.mjs` 通过，因此不修改覆盖登记。`scripts/qa/p18-integ-outside.json` 无需增删。

## 复现与结果

基线红测：`test-sticker-requirements.mjs` 为 1/6，真实要求报“表情主体特征须不超过40字”；新路由用例确认原实现只请求一次对话，没有带错误自动纠正。记录见 `red-sticker/summary.json`、`logs/red-routing.log`。

修后真实 args 原样通过校验，生成提示词为 508 字，包含“去除蓝紫背带”和“不拟人化”，没有固定保留配饰的要求。9 个动作和 9 条拟声词逐条对应。464 字重复主体确定性整理为 23 字；16 格最大字段组合为 1,188 字。详见 `requirements/summary.json`。

开发版测试服务商通过真实能力信封、运行器、服务、拆分、配字和结果复验，一次免费生成得到 9 张方形图片和 1 个表情包组；9 条配字均有实际像素，账本 1 次、费用 0。没有替换生成边界或对外请求。`mock-ui/` 包含三主题 × 1440/760 宽窗口截图与完整事实；`agent/` 包含确认/结果文案的三主题窄窗口截图。这里只验证免费测试服务商的完整软件链路，没有验证真实付费模型的柯基绘制质量。

| 检查 | 最终退出码 | 说明 |
| --- | ---: | --- |
| test-agent-run-preset.mjs | 0 | 29/29，含真实 args、长主体、安全尾部及原话动物要求 |
| test-agent-routing.mjs | 0 | 一次纠正、再次失败、禁止改路/改变格数、格式共用机会、错误终态 |
| test-sticker-requirements.mjs | 0 | 6/6 |
| test-sticker-preset-mock-ui.mjs | 0 | 一次免费生成、9 图、建组、9 配字 |
| test-sticker-ui.mjs | 0 | 10/10 |
| test-sticker-performance.mjs | 0 | 8/8，2048 九格主线程无 >200ms 长任务，Worker 全部结束 |
| test-assistant-preset-models.mjs | 0 | 型号选择与不兜底规则 |
| test-agent-prompt-hygiene.mjs | 0 | 更新后实际运行通过；最终驱动复用同一依赖结果 |
| test-media-prompt-rules.mjs | 0 | 原媒体规则不放宽 |
| test-capability-meta.mjs | 0 | 59 项；原目录散列不变，完整精确合同仍核对 |
| test-agent-schema-regex-support.mjs | 0 | 真实 schema 与 Codex 传输；最终驱动复用已通过结果 |
| test-run-task-coverage.mjs | 0 | 未新增执行入口 |
| test-sticker-split.mjs | 1 | 15/16；缺 `work/build-cache/g26-fixtures/g26-transparent.png`，真实整图九格用例已通过 |
| tsc --noEmit | 0 | 单独运行 |
| npm run build -- --configLoader runner --outDir work/build-cache/stk3-w/dist | 0 | 含 tsc 和 Vite；仅原有大 chunk 提醒 |

回归驱动均使用 `--normal --skip-build`，按测试家族选择必要叶子测试，`MOMO_QA_JOBS=1`、`MOMO_QA_BROWSER_JOBS=1`，端口 3400–3419；构建单独按任务指定命令运行。未跑整套回归、真实显卡、ComfyUI、OCR、网络或付费模型。按任务允许省略 `--bundle-check`。

驱动的实际命令、退出码和日志见 `summary.json` 与 `regression/`。修复了测试宿主的两个问题：schema AST 宿主漏了新增常量，改为抽取真实纯声明；能力目录宿主新增共享纯校验模块后仍禁止执行边界。新增说明最初超过原长度门槛，精简重复说明后为 3,960 字，原 3,965 字门槛保持不变。

每个浏览器测试均等待 `browser.close()` 和 `server.close()` 后退出，所有测试/构建命令已返回。系统级 `Get-CimInstance Win32_Process` 查询被拒绝，未改用其他命令绕过，也不据此宣称系统中没有残留进程。

验收证据保存后，已检查本轮编译、Vite、Chrome 与驱动临时目录均在本工作区 G 盘，且没有链接点。随后清理这些目录的命令被自动执行策略拒绝（只返回 `blocked by policy`），未实际删除，也未改用其他工具或命令绕过；约 137MiB 缓存暂时保留。同一命令中的 `git add` 未执行，改动保持未暂存。检查过的目标见 `cleanup-plan.json`。

## 修改既有断言的理由

1. `test-agent-run-preset.mjs`：画风拒绝边界由 31 改为 61 字，主体由 41 改为 12,001 字的滥用边界，符合本次明确要求；新增 400 多字可整理以及编码、控制字符、内部用语、截断后违规尾部等拒绝断言，未减少安全要求。
2. `test-agent-prompt-hygiene.mjs`：画风 30/31 边界改为 60/61；污染描述现在在更早的共享校验中拒绝，所以把规划和资源校验一同放入拒绝断言。600/1,200 字门槛不变。
3. `test-capability-meta.mjs`：只更新本次直达工具的精确描述、60/160 schema 及画风 61 字拒绝边界；原目录完整散列、风险、预算/执行接口、模型选择与提示词长度门槛不变。纯媒体校验接真实实现，其他执行边界继续拒绝。
4. `test-agent-schema-regex-support.mjs`：仅补抽取真实共享长度常量，没有放宽正则或不加载 store 的门禁。
5. `test-agent-routing.mjs`：原有断言保留；步骤替身现在保存真实步骤状态，新增最终不能遗留运行中步骤的断言。该断言第一次运行即通过，无需另改生产逻辑。

## 主仓补跑

请在有原始夹具的主仓补跑 `test-sticker-split.mjs`，补齐 `g26-transparent.png` 对应的真实 Alpha254/Worker 用例。本工作区未伪造、复制替代图或跳过该失败项。整套合并回归由主仓按既定安排执行。

证据总量约 2.5MB，低于 20MB；源码与测试文件列表及 SHA-256 见 `summary.json`。
