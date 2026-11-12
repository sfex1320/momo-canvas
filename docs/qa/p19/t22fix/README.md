# P19 t22fix

基线：`4e83eff854e8cd6fbdae2755d64b1801db4352da`（snap16）。仅本工作区实施，不提交、不推送、不改 Rust，不调用真实模型。

## 方案与验收

- [x] 从新任务入口传入的 `originalUserGoal`（直接规划时为用户输入的 goal）确定性提取调用、重试整数上限，逐项与设置取较小值。复用 planreq 的分句否定判断；排除引用、历史、示例，不从模型追加目标提取。
- [x] 原话更宽时记录设置更严的原因；原话没写上限时 limits 各字段保持。已冻结任务不补算或迁移。
- [x] 实际 limits 同时传给规划模型，0 重试阻止坏规划自动校正和正文审核失败后的重新生成。
- [x] 说明进入任务卡既有“详细记录”，不新增控件。新海报图层使用 Logo、主图及同角色序号，PSD 沿用名称，程序来源校验保留。
- [x] 已执行指定相关测试并逐项记录退出码；三主题、窄窗口、类型、构建和 bundle-check 已完成。两项历史设计测试缺夹具，仍未验收。

任务请求次数从任务规划开始计数，包括规划、执行及正文审核；创建任务前的助手理解需求、读取设计素材等对话请求不计入任务 `maxCalls`。按任务说明提供的真实 T22 记录，任务外对话 2 次，加任务内规划/正文/审核 3 次，共 5 次；这里的上限 10 指任务内请求，不追溯任务外的 2 次。本轮没有重跑真实 T22。

未找到已有的用户原话费用上限解析器；本次保持原费用设置，不新增费用语义推断。历史任务、旧画布图层名称不迁移。

## 验证记录

初始回归 `test-agent-user-call-limits.mjs` 退出 1，复现 24/1 未按 T22 原话收紧为 10/0，以及内容拒绝后生成与审核各发生 2 次。图层断言 RED 退出 1，旧名为 `logo:source-logo-a`、`image:source-image-a`；修改后该项 GREEN 退出 0。

最终新增测试 **34 项通过**：T22、设置更严、无上限逐字段保持、模型追加目标隔离、历史任务不回填、0 次请求建任务前停止、0 重试的坏规划/正文审核阻断，以及实际任务卡和实际海报组采用。否定/引用用例还包含跨逗号和换行的历史要求、Markdown 引用、代码块、后置否定、「不想限制」「不打算按」；均不误收紧。正文拒绝场景由生成/审核各 2 次降为各 1 次，下游保持阻断。原图层测试的 13 项原检查保留，新增第 14 项实际 Canvas 渲染与 PSD 读回名称检查。

所有调用都是受控的本地响应或模型传输桩；实际执行生产规划入口、调度器、画布采用及 PSD 写入/读取，没有真实模型、GPU、ComfyUI、OCR/Python 或原生 MOMO 操作。PNG 是技术夹具截图，不代表真实品牌设计质量验收。

| 门禁 | 命令 | 退出码 |
| --- | --- | --- |
| 类型 | `npx --no-install tsc --noEmit` | 0 |
| 构建（最终代码） | `npm run build -- --configLoader runner --outDir work/build-cache/p19-t22fix/dist` | 0 |
| 全量静态预检 | `node scripts/run-p13-integ.mjs --bundle-check` | 0 |
| 最终新增入口预检 | `node scripts/run-p13-integ.mjs --bundle-check --family=agent test-agent-user-call-limits.mjs` | 0 |
| 最终新增测试 | `node scripts/test-agent-user-call-limits.mjs` | 0（34/34） |
| 定向返验批次 | `node scripts/run-p13-integ.mjs --family=agent test-agent-user-call-limits.mjs test-agent-ctx-planning-entry.mjs test-agent-planreq-entry.mjs test-agent-planning-timeout-browser.mjs` | 0 |

全量静态预检：569 通过，其中 92 项仅部分覆盖；182 项不支持静态预检，0 失败。最终新增入口单独重新预检通过。没有执行整套业务回归。构建保留现有的大 chunk 提醒，没有改大小阈值。

初次 19 项相关脚本批次退出 1（15 通过、4 失败）；其中两项是下面说明的校正场景配置，已修正并独立复跑通过；两项是缺失历史夹具，保留退出 1。新增入口及补充预算检查合计后，最终 **22 项脚本退出 0，2 项退出 1（缺夹具）**。各项原始日志、前后值与源码 SHA256 见 [summary.json](summary.json)，最终新增检查明细见 [user-call-limits.json](user-call-limits.json)。所有运行的端口仅使用 2740–2759；新测试要求 `MOMO_QA_PORT`，不写死端口。

| 测试 | 退出码 | 结果 |
| --- | --- | --- |
| test-agent-content-persistence.mjs | 0 | 通过 |
| test-agent-content-scheduler.mjs | 0 | 通过 |
| test-agent-conversation-attachments.mjs | 0 | 通过 |
| test-agent-conversation-design.mjs | 0 | 通过 |
| test-agent-ctx-planning-entry.mjs | 0 | 通过 |
| test-agent-design-context-dataurl.mjs | 0 | 通过，含新增图层及 PSD 检查 |
| test-agent-design-delivery-lifecycle.mjs | 1 | 缺历史夹具，未验收 |
| test-agent-design-validation-rules.mjs | 0 | 通过 |
| test-agent-design-variant-rework.mjs | 1 | 缺历史夹具，未验收 |
| test-agent-goal-context-budget.mjs | 0 | 通过 |
| test-agent-goal-shared-budget.mjs | 0 | 通过 |
| test-agent-paid-budget.mjs | 0 | 通过 |
| test-agent-paid-region-ledger.mjs | 0 | 通过 |
| test-agent-paid-region-scheduler.mjs | 0 | 通过 |
| test-agent-planning-model-context.mjs | 0 | 通过 |
| test-agent-planning-output-boundary.mjs | 0 | 通过 |
| test-agent-planning-timeout-browser.mjs | 0 | 通过 |
| test-agent-planning-timeout.mjs | 0 | 通过 |
| test-agent-planreq-capability-negation.mjs | 0 | 通过 |
| test-agent-planreq-coverage.mjs | 0 | 通过 |
| test-agent-planreq-entry.mjs | 0 | 通过 |
| test-agent-planreq-replay.mjs | 0 | 通过 |
| test-agent-subscription-admission.mjs | 0 | 通过 |
| test-agent-user-call-limits.mjs | 0 | 通过 |

## 修改文件与断言理由

- `src/core/agentRuntime/userCallLimits.ts`：纯解析与逐项 min，保守排除否定和引用，未引入 store。
- `src/core/agentRuntime/capabilityDemand.ts`：提取既有分句否定函数供上限识别复用，能力判断的原正则及行为保持。
- `src/core/agentRuntime/runtime.ts`：首次创建时冻结上限并保存说明；规划提示使用实际值；0 重试不自动校正规划。
- `src/modules/agent/AgentRunFeed.tsx`：只在既有「详细记录」显示本次上限与计数口径，没有新控件或控件位移。
- `src/core/poster/originalPoster.ts`：按冻结来源中的同角色次序命名，跨比例保持同一素材同名。原元素 ID、素材 ID、SHA 及布局合同不改，程序核对继续使用 ID/SHA，名称仅供显示和导出。
- `scripts/test-agent-user-call-limits.mjs`：新增完整入口、调度器及截图检查。
- `scripts/test-agent-design-context-dataurl.mjs`：原 13 项检查未改；新增真实渲染、来源 ID/SHA 保留与 PSD 名称读回检查。
- `scripts/test-agent-planreq-entry.mjs`：仅自动校正专用场景将 maxRetries 从 0 配为 1，limits 的严格相等断言同步为该实际设置；仍要求 crop 被拒、两次原模型请求及正确 4K 计划，其他场景仍为 0。
- `scripts/test-agent-ctx-planning-entry.mjs`：仅自动校正场景明确允许 1 次重试，原两次调用、invalid/accepted 和 4K 断言不变，增加冻结 maxRetries=1 的断言；默认仍为 0。
- `scripts/test-agent-planning-timeout-browser.mjs`：仅超时后再自动校正的场景配置 1 次重试；仍严格要求总规划 3 次及 unknown/invalid/accepted，增加 maxRetries=1 断言；其他场景仍为 0。
- `docs/使用说明/MOMO创作助手-使用说明.md`、`docs/使用说明/品牌设计素材.md`：说明入口、上限口径、0 重试行为及普通图层名称。

上述三项旧测试原先配置 0 重试却要求自动校正一次，与本次明确上限的产品行为冲突。修改的是这些场景的输入授权，原调用数、输出和拒绝门槛均未放宽。没有改排除/预期失败登记。

## 截图

| 主题 | 1280 宽 | 360 窄窗口 |
| --- | --- | --- |
| 云白 | [查看](screenshots/limits-light-1280.png) | [查看](screenshots/limits-light-360.png) |
| 深空蓝 | [查看](screenshots/limits-dark-1280.png) | [查看](screenshots/limits-dark-360.png) |
| 深邃黑 | [查看](screenshots/limits-black-1280.png) | [查看](screenshots/limits-black-360.png) |

已人工查看三主题和窄窗口；新增说明可读，无横向溢出。[实际可编辑组图层名](screenshots/design-layer-names.png) 显示「Logo」「主图」，没有把来源素材 ID 显示为标题；PSD 同名由实际读回断言验证。

## 未通过与主仓补跑

- `test-agent-design-delivery-lifecycle.mjs` 缺 `work/agent-runs/20261025-design-conversation/variant-native-resumed/normal-reopen-state.json`。
- `test-agent-design-variant-rework.mjs` 缺 `work/agent-runs/20261025-design-conversation/native-scope-fixed/actual-result.json`。

两项都在读取夹具时退出 1，未进入业务断言；没有伪造替代夹具，没有访问主仓或 AppData。请在主仓有原夹具的环境补跑这两项，以及合并后的整套业务回归。本轮不新增真实付费模型运行，原生桌面/重启恢复也未验收。

## 清理

证据已复制到本目录，大小约 1.1 MB。清理前已核实本任务缓存绝对路径位于当前工作区，2791 个文件共 355,894,733 字节（约 339 MiB），链接点为 0，共享 `node_modules` 顶层条目为 27。

删除命令在进程创建前被自动批准审查拒绝，原因仅为 `blocked by policy`。没有更换命令、工具或权限模式重试；本任务缓存仍保留，释放空间为 0。共享依赖和只读夹具未清理。见 [cleanup.json](cleanup.json) 与 summary.json。
