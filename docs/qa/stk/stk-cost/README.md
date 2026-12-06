# stk-cost 验收记录

本轮在 `G:/Project/momo-wt/stk-cost` 修复任务费用上限无法放宽、规划明确拒绝被误记为未知结果、同画布问题按钮连带禁用。未调用真实模型、未改 Rust、未改账户或用户数据，未提交或推送。

实施顺序：先复现费用与规划拒绝的失败用例；扩展现有 `callLimits`/任务卡及只增不改的 `limitGrants`；接通规划、对话与质检原入口；运行相关回归、打包预检、类型检查及构建，留存离线浏览器截图。

实现要点：费用预估使用原模型检查的 `estimatedCost`；并发步骤预留未入账费用；旧授权缺少 `kind` 仍按次数解释。费用只能提高到10000元，其他限制与成果不变。设置默认值提高后，用户仍须在当前任务卡同意。未知费用授权保持独立。预算为空的旧问题可以经原回答入口重新规划。

规划传输层明确4xx（排除408/499）保存 `rejected`，原调用计数与错误详情保留，允许原入口重新规划。SSE/网络错误正文提及HTTP400不视为请求拒绝。旧未知规划记录只有明确传输拒绝证据才能按拒绝处理；真实未知结果仍阻断同画布重复提交。按钮禁用时显示具体原因。

有意调整的旧断言：

- `test-agent-call-limit-raise.mjs` 的费用不足断言从“无次数卡”改为“待确认的费用卡”，仍要求零执行，未知费用仍无提额卡。
- 同文件的持久目标费用耗尽断言改为费用追加卡；未知费用和时间耗尽仍没有追加卡。
- 同文件的模型桩新增只读 `inspectAgentModel` 出口，未覆盖调用立即拒绝，原次数估算断言不变。
- `test-agent-user-status.mjs` 的纯模块名单加入纯 `planningPolicy`；递归禁止Store/UI依赖的检查不变。
- `plan.ts` 仅允许“存在有效问题、尚无任务”的初始计划；无问题的空计划、空增量及坏问题继续拒绝。新增实际规划入口回归覆盖该用户明确要求的兼容行为。
- AST片段宿主补齐新增纯函数导入；执行边界仍使用原拒绝桩，不放行额外模型调用。

测试最终结果、退出码和变更文件见本目录汇总JSON。测试中间文件均在本工作区 `work/build-cache/stk-cost`；浏览器只使用隔离来源及本地响应。需要主仓补做真实OpenAI账户流程和全量回归。

登记：`run-task-coverage.json` 新增 `requestAgentRunCostLimit` 短授权入口的归属说明。无需修改 `p18-integ-outside.json` 或 `p13-integ-policy.mjs`。

## 最终结果

- 费用专项9组、次数/共享授权13组、规划拒绝3组、真实浏览器6组：退出码均0。
- 费用卡与设置页三主题、1000/360窗口截图6张；真实创作助手1280/360截图6张。无页面异常，无外部请求。
- 首轮相关回归退出1；修复测试桩与费用预检状态后定向复跑退出1（含夹具缺失），实际answer抽取依赖补齐后单独复跑退出0。合并最终逐项结果：101通过、10失败；失败均为下列缺失夹具，不能当作通过。
- 全量静态预检：582通过、7失败、91部分覆盖、188不支持（退出1）；7项修复后复检：12通过、0失败、4部分覆盖、2不支持（退出0）。合并后没有静态打包失败。
- `npx tsc --noEmit`、指定命令构建、`git diff --check`：退出码均0。

初轮已验证项按风险复用，未再重跑所有109项；修改后重验33项及驱动加入的链路冒烟。真实费用模型、原生桌面及全量业务回归留主仓执行。

额外测试宿主修正：`test-agent-conversation-runtime.mjs` 提取真实answer函数时新增实际纯费用判断导入，预算写入/停止端口仍明确拒绝，并增加外来对话“继续/暂不生成”零修改断言；`test-agent-goal-w16f.mjs` 与共享模型宿主缺省拒绝未提供的估价端口，不伪造免费估价。未改变既有业务断言。首次回归、复跑及静态预检的完整日志压缩保存为 `logs.json.gz`。

本轮第一次类型检查发现不存在的校验模式名称，已改为仅初始规划显式启用 `questionOnly`；通用及增量校验默认仍拒绝空任务。浏览器测试初稿修正了单价导入覆盖测试模型、测试角色名称等夹具问题，未放宽产品校验。费用预检任务恢复原有blocked状态，旧图片请求持久化的强断言原样通过。

## 未通过与主仓补跑

- `test-agent-conversation-review-resume.mjs`：退出1，缺少 work/agent-runs/20261017-t16-unattended/round-2/second-storyboard-rejection-before.json。
- `test-agent-goal-answer-scope.mjs`：退出1，缺少 work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run3-after-answers.json。
- `test-agent-goal-delivery-finalization.mjs`：退出1，缺少 work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-bounded-layout-native-stopped-final.json。
- `test-agent-goal-preflight.mjs`：退出1，脱离历史夹具的断言已执行；在读取 work/agent-runs/20261027-autonomy-native-acceptance/preflight-scope.json 时失败。
- `test-agent-local-execution-scope.mjs`：退出1，缺少 work/agent-runs/20261028-backlog-completion/m1/native/inspect-m1.mjs。
- `test-agent-programmatic-delivery-evidence.mjs`：退出1，缺少 work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-bounded-layout-native-stopped-final.json。
- `test-agent-reused-asset-delivery.mjs`：退出1，缺少测试要求的本次真实原生配置脱敏目录快照；未读取AppData或制造替代快照。
- `test-agent-text-only-task-scope.mjs`：退出1，缺少 work/agent-runs/20261017-ollama-recovery/goal-original-selected-image.txt。
- `test-p13-integration-runtime.mjs`：退出1，缺少 work/build-cache/parts-fixtures/real-20261106/job.fixture.json。
- `test-vector-parts-vision-runtime.mjs`：退出1，缺少 work/build-cache/parts-fixtures/autumn-poster-screenshot.png，导致图片解码失败、等待界面超时。

主仓恢复夹具后补跑以上脚本及整套回归，并完成真实OpenAI照片→9个透明卡通表情包流程。

## 变更文件

- `docs/qa/stk/stk-cost/`
- `docs/使用说明/MOMO自主创作-长任务继续.md`
- `scripts/qa/agent-call-limit-ui.mjs`
- `scripts/qa/agent-test-support.mjs`
- `scripts/run-task-coverage.json`
- `scripts/test-agent-call-limit-raise.mjs`
- `scripts/test-agent-conversation-runtime.mjs`
- `scripts/test-agent-cost-limit-browser.mjs`
- `scripts/test-agent-cost-limit-raise.mjs`
- `scripts/test-agent-goal-w16f.mjs`
- `scripts/test-agent-planning-rejection.mjs`
- `scripts/test-agent-user-status.mjs`
- `src/core/agentRuntime/agentUserStatus.ts`
- `src/core/agentRuntime/callLimitEstimate.ts`
- `src/core/agentRuntime/callLimitPolicy.ts`
- `src/core/agentRuntime/callLimits.ts`
- `src/core/agentRuntime/conversation.ts`
- `src/core/agentRuntime/goalLifecycleHost.ts`
- `src/core/agentRuntime/goalSupervisor.ts`
- `src/core/agentRuntime/goalSupervisorHost.ts`
- `src/core/agentRuntime/plan.ts`
- `src/core/agentRuntime/planningPolicy.ts`
- `src/core/agentRuntime/planningReceipts.ts`
- `src/core/agentRuntime/runtime.ts`
- `src/core/agentRuntime/scheduler.ts`
- `src/core/agentRuntime/store.ts`
- `src/core/services/llm.ts`
- `src/core/types.ts`
- `src/modules/agent/AgentCallLimitCard.tsx`
- `src/modules/agent/AgentRunFeed.tsx`
- `src/modules/settings/tabs/AgentTab.tsx`

逐项测试退出码、源码SHA与静态预检覆盖见 [summary.json](summary.json)。[真实界面云白](screenshots/cost-light-1280.png)、[深空蓝窄窗口](screenshots/cost-dark-360.png)、[费用追加与设置页](screenshots/call-limits-light-1000.png)。

## 临时缓存清理

已核对本轮缓存绝对落点及链接点（0），依赖目录顶层条目清理前后均27。递归删除 `work/build-cache/stk-cost` 的命令被自动审批检查拒绝（`blocked by policy`），没有实际执行删除；缓存保留，没有换工具、命令或权限绕过。详见 `cleanup.json`。
