# stk4-ux：任务卡详细记录

基线 `06e448c3`。仅本工作区；没有提交、推送、启动 MOMO、读取 AppData 或调用真实模型。构建、浏览器临时目录及测试日志均在 `work/build-cache/stk4-ux/`。QA 端口 3480–3499；已核对 Windows 排除端口，未冲突。

## 本次变化

- 打开「详细记录」后，默认只展开「做了什么」；检查结果、用量与技术记录独立折叠并记忆偏好，存储拒绝不阻断查看。
- 每步显示作品短名、状态、实际用时、模型、已计费用及实际发送参数的中文标签，按实际开始时间排列；保留所有步骤，包括失败、未执行和已归档步骤。
- 检查结果逐条对应原交付要求，区分通过、无法自动确认和未通过；当前输出与原生成、审核绑定不一致时不沿用旧通过结论。画质、尺寸复用既有参数核验模块；尺寸只读实际结果，不拿请求尺寸充当输出。
- 完成总结不截取前三项，成功案例包含故事、两段画面描述和两张插图。成果审核行显示「✓ 已检查 / ⚠ 待你确认」。
- 原质量报告、事件原文、参数 JSON、编号与数量、停止原因、处理轮数、旧正文与处置说明集中到技术记录；复制与屏幕上的技术全文使用同一字符串。
- 七类普通事件改为用户文案，原说明追加在 `technicalMessage`；原停止原因及事件类型、身份字段不变。续批恢复仍按同一精确原文规则核对，新旧记录兼容。
- 任务卡读取原执行器的当前任务锁，处理循环两轮之间的 ready/paused 不显示继续按钮；规划显示预计等待与每秒更新的已用时间，停止沿用原动作。
- 使用说明已补充「详细记录怎么看」。未改 `goalLifecycleHost.ts`、`assistantPreset.ts`、Rust、外部策略登记或模型提交逻辑。

## 验收范围

真实夹具：`work/build-cache/stk-fixtures/real-runs-today.json`，三条记录原样只读。包括 negative_prompt 400 暂停、检查未确认、三句话故事与两张插图成功。

历史画布与原图不在这份夹具中，浏览器验收使用同画布 ID 的空只读画布，不伪造历史节点、预览图、文件检查或当前来源证明。当前来源不能核对时显示待确认；原有历史通过说明仍保存在技术记录。截图标注此限制。

旧图片记录未保存最终 HTTP 请求的完整提示词；界面显示已保存的创作要求或上游画面描述并注明范围，不声称它们就是最终发送内容。没有对应现成操作的采用、单项重做按钮没有新增执行通道；现有问题选项仍保留，可使用「在输入框说明修改」聚焦原输入框，不覆盖草稿、不自动发送。

## 断言及测试宿主调整理由

1. 六个旧任务卡宿主为原 goalSupervisorHost 桩补只读 `isAgentGoalSupervisionRunning=()=>false`，原执行、恢复、授权拒绝边界保持不变。新浏览器和 SSR 用例另行模拟真实执行锁为 true 的轮间状态。
2. 新真实记录测试最初误将计划数组当作执行次序。第二条记录中的两段画面描述实际先并行开始，再生成插图；断言改为任务 ID 集合严格一一对应，并核对真实记录的开始时间非递减，模型和参数按任务 ID 对应。另有乱序的内存反例严格验证实际排序，未降低覆盖。
3. `test-agent-canvas-clean` 原来静态要求 Feed 直接调用质量报告；拆分后改核 Feed → 详细组件 → 技术全文 → 原质量报告的完整调用链，并执行原报告逐字包含断言。`test-agent-goal-integration` 同样核实 run/view 的传递、逐条要求生成和每行 ID 接线，替代查找旧文案。
4. `test-agent-canvas-clean-ui` 改在技术层同一 `pre` 核对完整质量信息与原始 JSON；`test-agent-conversation-ui` 保留错误、定位、历史折叠和禁止恢复参数检查，定位改为真实步骤按钮，成功核对用户状态摘要。原文和行为断言均保留。
5. `test-agent-feed-{codex-recovery,stop-during-continue,cost-consent}` 补全原隔离任务桩缺少的 data、dependsOn、inputs、预算及原报告数组；两个 React 桩补齐惰性状态初始化语义。没有改动业务允许、拒绝或次数断言。
6. `test-agent-p18-g2-ui` 先打开技术记录再查看、定位旧版本；`test-agent-p19-design-ui` 仍逐项核对内部编号、处理轮数和完整执行长句，并新增普通检查清单与原要求 ID 的严格映射。用例结束主动收起详细记录，避免新偏好记忆影响后续默认视图截图。
7. `test-agent-planning-timeout-browser` 的原中断收费说明归入技术层，先打开该层再核对原文。`test-agent-user-call-limits` 先打开用量，仍严格核对用户冻结上限与计数范围说明。
8. `test-agent-goalrun-ui` 仍在普通步骤中核对实际放大失败原因；工具把图片当文字的原始诊断改在技术层读取。无停止原因时不新增虚构的停止条目。
9. `test-agent-p19-titles-ui` 核对计划和成果提示只显示短名、不含内部编号；原完整目标逐字保存在技术全文中。`test-stk-agent-titles-ui` 先打开技术层，再核对同样的实际 JSON 值及三条记录数量。
10. `test-agent-p19-uiint2-review` 将宽度比较对象改为父容器扣除内边距后的可用内容宽度，仍要求误差不超过 12px，灰字仍严格核对原令牌。
11. `test-board-agent-cold-storage-ui` 的抽取宿主补入真实只读详细组件、展示函数和执行锁查询桩；恢复摘要原文改在技术层核对，并增加普通层不得出现原摘要的断言，保留原文完整性及加载次数检查。

完整执行结果、缺失夹具清单、改动文件及最终截图见同目录 `summary.json`；逐次原始日志保留在上述 G 盘缓存目录，最终执行记录见下表。

<!-- stk4-results:start -->
## 最终执行记录

新增功能测试 35 项通过（SSR 14、浏览器 10、来源与费用边界 8、事件 3）。逐脚本最后记录：49 项退出 0，6 项因缺历史夹具退出 1。类型检查、生产构建、异步入口登记、主包门禁均退出 0；主包 **1,858,576 字节**，上限 2,000,000。

最终静态预检退出 0：46 项可还原入口通过、0 失败、13 项无法还原、6 项部分还原。静态预检不执行业务断言；不能静态还原的项不冒充通过，实际执行结果单列。

初轮/返工阶段出现的旧选择器、缺少只读导出与测试数据已逐项修正；后期采集运行曾在浏览器启动/页面加载前超时，单项串行复跑成功。未提高断言阈值或测试超时，未改外部策略登记。

| 脚本 | 退出码 | 范围/说明 | 证据 |
| --- | ---: | --- | --- |
| `build` | 0 | 通过 | [日志](logs/build.log) |
| `test-agent-action-parse-trailing.mjs` | 0 | 通过 | [日志](logs/test-agent-action-parse-trailing.mjs.log) |
| `test-agent-action-validation-feedback.mjs` | 0 | 通过 | [日志](logs/test-agent-action-validation-feedback.mjs.log) |
| `test-agent-append-landing-consistency.mjs` | 1 | 缺少历史夹具；保留退出码1，需主仓补跑 | [日志](logs/test-agent-append-landing-consistency.mjs.log) |
| `test-agent-call-limit-raise.mjs` | 0 | 通过 | [日志](logs/test-agent-call-limit-raise.mjs.log) |
| `test-agent-canvas-clean-ui.mjs` | 0 | 通过 | [日志](logs/test-agent-canvas-clean-ui.mjs.log) |
| `test-agent-canvas-clean.mjs` | 0 | 通过 | [日志](logs/test-agent-canvas-clean.mjs.log) |
| `test-agent-conversation-ui.mjs` | 0 | 通过 | [日志](logs/test-agent-conversation-ui.mjs.log) |
| `test-agent-cost-limit-raise.mjs` | 0 | 通过 | [日志](logs/test-agent-cost-limit-raise.mjs.log) |
| `test-agent-definite-rejection.mjs` | 0 | 通过 | [日志](logs/test-agent-definite-rejection.mjs.log) |
| `test-agent-derived-evidence.mjs` | 0 | 通过 | [日志](logs/test-agent-derived-evidence.mjs.log) |
| `test-agent-derived-sections.mjs` | 0 | 通过 | [日志](logs/test-agent-derived-sections.mjs.log) |
| `test-agent-design-delivery-lifecycle.mjs` | 1 | 缺少历史夹具；保留退出码1，需主仓补跑 | [日志](logs/test-agent-design-delivery-lifecycle.mjs.log) |
| `test-agent-event-language.mjs` | 0 | 通过 | [日志](logs/test-agent-event-language.mjs.log) |
| `test-agent-feed-codex-recovery.mjs` | 0 | 通过 | [日志](logs/test-agent-feed-codex-recovery.mjs.log) |
| `test-agent-feed-cost-consent.mjs` | 0 | 通过 | [日志](logs/test-agent-feed-cost-consent.mjs.log) |
| `test-agent-feed-known-preflight.mjs` | 1 | 缺少历史夹具；保留退出码1，需主仓补跑 | [日志](logs/test-agent-feed-known-preflight.mjs.log) |
| `test-agent-feed-stop-during-continue.mjs` | 0 | 通过 | [日志](logs/test-agent-feed-stop-during-continue.mjs.log) |
| `test-agent-goal-decision-abandon.mjs` | 1 | 缺少历史夹具；保留退出码1，需主仓补跑 | [日志](logs/test-agent-goal-decision-abandon.mjs.log) |
| `test-agent-goal-integration.mjs` | 0 | 通过 | [日志](logs/test-agent-goal-integration.mjs.log) |
| `test-agent-goal-known-stop-resume.mjs` | 0 | 通过 | [日志](logs/test-agent-goal-known-stop-resume.mjs.log) |
| `test-agent-goal-multistep-delivery.mjs` | 0 | 通过 | [日志](logs/test-agent-goal-multistep-delivery.mjs.log) |
| `test-agent-goal-supervisor.mjs` | 0 | 通过 | [日志](logs/test-agent-goal-supervisor.mjs.log) |
| `test-agent-goalrun-history.mjs` | 0 | 通过 | [日志](logs/test-agent-goalrun-history.mjs.log) |
| `test-agent-goalrun-ui.mjs` | 0 | 通过 | [日志](logs/test-agent-goalrun-ui.mjs.log) |
| `test-agent-p18-g2-ui.mjs` | 0 | 通过 | [日志](logs/test-agent-p18-g2-ui.mjs.log) |
| `test-agent-p18-g2.mjs` | 0 | 通过 | [日志](logs/test-agent-p18-g2.mjs.log) |
| `test-agent-p19-design-ui.mjs` | 0 | 通过 | [日志](logs/test-agent-p19-design-ui.mjs.log) |
| `test-agent-p19-layout.mjs` | 0 | 通过 | [日志](logs/test-agent-p19-layout.mjs.log) |
| `test-agent-p19-titles-ui.mjs` | 0 | 相关叶子测试 | [日志](logs/test-agent-p19-titles-ui.mjs.log) |
| `test-agent-p19-uiint2-review.mjs` | 0 | 相关叶子测试 | [日志](logs/test-agent-p19-uiint2-review.mjs.log) |
| `test-agent-panel-layout.mjs` | 0 | 通过 | [日志](logs/test-agent-panel-layout.mjs.log) |
| `test-agent-persistent-conversation-continue.mjs` | 0 | 通过 | [日志](logs/test-agent-persistent-conversation-continue.mjs.log) |
| `test-agent-planning-rejection.mjs` | 0 | 通过 | [日志](logs/test-agent-planning-rejection.mjs.log) |
| `test-agent-planning-timeout-browser.mjs` | 0 | 通过 | [日志](logs/test-agent-planning-timeout-browser.mjs.log) |
| `test-agent-planning-timeout.mjs` | 0 | 通过 | [日志](logs/test-agent-planning-timeout.mjs.log) |
| `test-agent-readable-text.mjs` | 0 | 通过 | [日志](logs/test-agent-readable-text.mjs.log) |
| `test-agent-ready-run-continuation.mjs` | 0 | 通过 | [日志](logs/test-agent-ready-run-continuation.mjs.log) |
| `test-agent-run-detail-integrity.mjs` | 0 | 相关叶子测试 | [日志](logs/test-agent-run-detail-integrity.mjs.log) |
| `test-agent-run-details-browser.mjs` | 0 | 相关叶子测试 | [日志](logs/test-agent-run-details-browser.mjs.log) |
| `test-agent-run-details-ux.mjs` | 0 | 相关叶子测试 | [日志](logs/test-agent-run-details-ux.mjs.log) |
| `test-agent-run-feed-delivery-view.mjs` | 1 | 缺少历史夹具；保留退出码1，需主仓补跑 | [日志](logs/test-agent-run-feed-delivery-view.mjs.log) |
| `test-agent-run-presentation-ui.mjs` | 0 | 通过 | [日志](logs/test-agent-run-presentation-ui.mjs.log) |
| `test-agent-runtime-conversation-guards.mjs` | 0 | 通过 | [日志](logs/test-agent-runtime-conversation-guards.mjs.log) |
| `test-agent-runtime.mjs` | 0 | 通过 | [日志](logs/test-agent-runtime.mjs.log) |
| `test-agent-task-display-title.mjs` | 0 | 通过 | [日志](logs/test-agent-task-display-title.mjs.log) |
| `test-agent-text-deliverables.mjs` | 1 | 缺少历史夹具；保留退出码1，需主仓补跑 | [日志](logs/test-agent-text-deliverables.mjs.log) |
| `test-agent-user-call-limits.mjs` | 0 | 相关叶子测试 | [日志](logs/test-agent-user-call-limits.mjs.log) |
| `test-agent-user-status.mjs` | 0 | 通过 | [日志](logs/test-agent-user-status.mjs.log) |
| `test-board-agent-cold-storage-ui.mjs` | 0 | 通过 | [日志](logs/test-board-agent-cold-storage-ui.mjs.log) |
| `test-canvas-subscription-regressions.mjs` | 0 | 仅新任务卡测试，不运行嵌套全量回归 | [日志](logs/test-canvas-subscription-regressions.mjs.log) |
| `test-p18-w4-bundle.mjs` | 0 | 通过 | [日志](logs/test-p18-w4-bundle.mjs.log) |
| `test-run-task-coverage.mjs` | 0 | 相关叶子测试 | [日志](logs/test-run-task-coverage.mjs.log) |
| `test-stk-agent-titles-ui.mjs` | 0 | 相关叶子测试 | [日志](logs/test-stk-agent-titles-ui.mjs.log) |
| `tsc` | 0 | 通过 | [日志](logs/tsc.log) |

## 需主仓补跑

- `test-agent-append-landing-consistency.mjs`：缺 `work/agent-runs/20261103-codex-runtime/fixtures/codex-run-unlanded-append.json`。
- `test-agent-design-delivery-lifecycle.mjs`：缺 `work/agent-runs/20261025-design-conversation/variant-native-resumed/normal-reopen-state.json`。
- `test-agent-feed-known-preflight.mjs`：缺 `work/agent-runs/20261027-autonomy-native-acceptance/run-boot8-before-continuation.json`。
- `test-agent-goal-decision-abandon.mjs`：缺 `work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run8-decision-cancel.json`。
- `test-agent-run-feed-delivery-view.mjs`：缺 `work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-bounded-layout-native-stopped-final.json`。
- `test-agent-text-deliverables.mjs`：缺 `work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/semantic-layout-native-source-before-tools.json`。

## 改动文件

- `docs/使用说明/MOMO自主创作-长任务继续.md`
- `scripts/run-task-coverage.json`
- `scripts/test-agent-canvas-clean-ui.mjs`
- `scripts/test-agent-canvas-clean.mjs`
- `scripts/test-agent-conversation-ui.mjs`
- `scripts/test-agent-design-delivery-lifecycle.mjs`
- `scripts/test-agent-event-language.mjs`
- `scripts/test-agent-feed-codex-recovery.mjs`
- `scripts/test-agent-feed-cost-consent.mjs`
- `scripts/test-agent-feed-known-preflight.mjs`
- `scripts/test-agent-feed-stop-during-continue.mjs`
- `scripts/test-agent-goal-integration.mjs`
- `scripts/test-agent-goalrun-ui.mjs`
- `scripts/test-agent-p18-g2-ui.mjs`
- `scripts/test-agent-p19-design-ui.mjs`
- `scripts/test-agent-p19-titles-ui.mjs`
- `scripts/test-agent-p19-uiint2-review.mjs`
- `scripts/test-agent-persistent-conversation-continue.mjs`
- `scripts/test-agent-planning-timeout-browser.mjs`
- `scripts/test-agent-run-detail-integrity.mjs`
- `scripts/test-agent-run-details-browser.mjs`
- `scripts/test-agent-run-details-ux.mjs`
- `scripts/test-agent-run-feed-delivery-view.mjs`
- `scripts/test-agent-user-call-limits.mjs`
- `scripts/test-board-agent-cold-storage-ui.mjs`
- `scripts/test-stk-agent-titles-ui.mjs`
- `src/core/agentRuntime/appendLanding.ts`
- `src/core/agentRuntime/goalSupervisor.ts`
- `src/core/agentRuntime/goalSupervisorHost.ts`
- `src/core/agentRuntime/qualityReportText.ts`
- `src/core/agentRuntime/runtime.ts`
- `src/core/agentRuntime/scheduler.ts`
- `src/core/types.ts`
- `src/modules/agent/AgentRunDetails.tsx`
- `src/modules/agent/AgentRunFeed.tsx`
- `src/modules/agent/AgentRunPlan.tsx`
- `src/modules/agent/agentRunDetailModel.ts`
- `src/modules/agent/agentRunPresentation.ts`
- `src/modules/agent/autonomous.css`

## 截图

[用户原截图](screenshots/before-user-details.png)；[light 320](screenshots/details-light-320.png)、[dark 320](screenshots/details-dark-320.png)、[black 320](screenshots/details-black-320.png)、[light 720](screenshots/details-light-720.png)、[dark 720](screenshots/details-dark-720.png)、[black 720](screenshots/details-black-720.png)。六张最终图均为真实记录、空只读画布，无横向溢出；原图不在夹具中，定位/预览不可用状态如实显示。
<!-- stk4-results:end -->
