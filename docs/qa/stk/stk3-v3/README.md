# stk3-v3：v 合入后三项 Agent 回归

基线 `a64fcfb6`；工作区 `G:/Project/momo-wt/stk3-v3`。本轮直接使用 Codex 与只读内置子智能体，未调用外部编码服务，未提交或推送；未修改 Rust、stk3-t2 文件或排除登记。

## 结果

最初三项均在 `--normal` 下通过：ComfyUI 16/16、本机视觉 28/28、文字范围 8/8，退出码均为 **0**。相关检查共 **68 项：59 通过，9 项缺历史夹具失败（退出码均为 1）**；没有将缺件计为通过或预期失败。`test-run-task-coverage.mjs`、`test-agent-goal-multistep-delivery.mjs`、`test-agent-media-parameters.mjs`、`test-agent-goal-review-facts.mjs` 均退出 **0**。完成原子落盘的 26 个可运行用例通过，剩余 1/27 因缺原44历史账本失败。

最终 `npm run build -- --configLoader runner --outDir work/build-cache/stk3-v3/dist`（`tsc && vite build`）退出 **0**。有既有大包体提示与 npm 的 store-dir 环境配置警告，没有构建错误。实际详细结果、指令、退出码与源码 SHA256 见 [summary.json](summary.json)。

## 根因与最小修复

1. **ComfyUI 返工守卫被跳过。** `outputKind(comfy)` 的缺省值为图片，原先任意 pending ComfyUI 都使已完成图片跳过审核。现在只把有明确图片合同、冻结的本地图片模板，或尚未达到所需图片数量的 ComfyUI 纳入等待。没有图片合同的下游 ComfyUI 不再吞掉原质量 FAIL，离线时继续沿既有提示阻断，不增加返工次数，不写返工提交意图。已完成产物与质量回执保留。
2. **首次图片读取早于模型冻结。** 首次读字节、dataUrl、尺寸之前即冻结模型、原任务、需求、画布/对话与源签名，整批读取后复核，后续 metadata、提交意图、模型调用和保存沿用该快照。metadata 查询仍在历史回执检查后；已有同源回执在当前选模不可用时仍可复用。读图片期间发生变化时，零 metadata/聊天请求、零新审核意图。
3. **第三项是测试期望过时，产品分类不变。** JSON 恢复后的文字范围入口已正确抛错，根本没有返回 failed/unknown。原失败实际在随后 `reset('请生成图片。')` 的允许媒体分支：runner 已经过 beforeSubmit，返回裸 failed，没有请求边界的明确拒绝证据。当前 `bridge.ts` 与 `imageRequestOutcome.ts` 按证据保留 unknown 正确；本地历史快照11 `24825990` 已有该分类，早于当前 v/v2 快照，未改产品分类。

不能用“排除全部下游”处理第一项：真实多步夹具的 `creek_image` 就依赖 `forest_image`。补测证明第二张 pending 时零审核，恢复完成后两轮核查每轮都实际携带两张图，保留 v 的完整多图检查。

## 每个断言调整的理由

- 仅将**允许媒体分支的裸生图失败**从 `failed` 改为严格 `unknown`，同时新增原错误保留、runner=1、提交=1、意图=1 的断言。beforeSubmit 已过而无受理结论，不能靠测试桩的错误字符串宣称服务商已拒绝。
- JSON 恢复后的原 `assert.rejects` 保留，补充模型检查=0、runner=0、提交=0、意图=0，以及冻结输入深相等。该本地确定性拒绝不建立请求记录，也不改变请求结果分类。
- 新增使用真实 `createImageRequestError(400, ...)` 的明确拒绝证据，必须严格返回 `failed` 并保留未受理原因。保留文本执行原有 `failed` 和独立 TextRouting 拒绝，防止一概改成 unknown。
- ComfyUI、本机能力原失败断言未放宽。增加明确图片等待/ComfyUI 合同/数量未齐边界，3 种首次读取边界 × 8 类变化，已存回执无选模复用，以及第二张图片预读变更的零提交检查。

## 前后实测

| 测试 | 基线 | 修后 --normal |
| --- | --- | --- |
| test-agent-comfy-availability-guard | 首例 blocked=false，预期 true；退出1 | 16/16，退出0 |
| test-agent-local-vision-capabilities | 25/26，提前读尺寸后受控 chat=1；退出1 | 28/28，首次读取变更为零 metadata/chat/intent；退出0 |
| test-agent-text-only-task-scope | 5/6，允许媒体分支实际 unknown；退出1 | 8/8；文字拒绝零提交，裸失败 unknown，明确拒绝 failed；退出0 |

新增首次读取测试在产品修复前独立执行为 25通过/2失败（原用例与新增用例均因漏拒绝失败），修复后通过。所有本轮模型与 HTTP 都是受控端口，无真实付费、ComfyUI、OCR 或显卡执行。

## 文件

- `src/core/agentRuntime/goalLifecycleHost.ts`
- `scripts/test-agent-comfy-availability-guard.mjs`
- `scripts/test-agent-local-vision-capabilities.mjs`
- `scripts/test-agent-text-only-task-scope.mjs`
- `scripts/test-agent-goal-multistep-delivery.mjs`
- `docs/使用说明/MOMO创作助手-使用说明.md`
- 本目录 `README.md`、`summary.json` 与日志。

界面无变化：恢复既有审核与离线返工阻断流程和原提示，没有组件、入口、布局或主题样式变更，因此未拍三主题/窄窗口截图。使用说明补充多图等待与离线返工的实际行为。

## 执行方法与资源

- 先查 `netsh int ipv4 show excludedportrange protocol=tcp`，3380–3399 不在保留范围内。
- `TEMP/TMP/TMPDIR=work/build-cache/stk3-v3`；QA 缓存/证据在其 baseline、final 子目录；测试均通过 `MOMO_QA_EVIDENCE` 写临时证据，再归档日志到本目录。
- `MOMO_QA_PORT=3380`、`MOMO_QA_PORT_END=3399`，`MOMO_QA_JOBS=1`、`MOMO_QA_BROWSER_JOBS=1`，driver `maxParallel=1`。每个驱动完成退出后再开下一个；浏览器基准返回并关闭服务，结束时 3380–3399 无残留监听。CIM 全进程列表无访问权限，未尝试绕过；以等待受管命令退出、测试自身 finally 和端口核对为证。
- 主命令：`node scripts/run-p13-integ.mjs --normal --family=agent --skip-build <66项>`，退出1（仅9项缺件）；另外串行执行 `--family=run test-run-task-coverage.mjs` 和 `--family=negative test-negative-image-reconcile.mjs`，均带 `--normal --skip-build`，退出0。66项驱动耗时133.491秒，校验源码在测试期间未变、未改旧证据。
- `--skip-build` 仅避免三批重复编译；最终另按用户要求运行完整生产构建，包含 tsc。按授权省略 `--bundle-check`；没有跑整套回归、真实模型、硬件或桌面应用，也未安装依赖。

## 搜索结果与逐项退出码

`rg -l 'goalLifecycleHost|goalMediaParameters|goalQuality|goalDeliveryEvidence' scripts -g 'test-*.mjs'` 命中 **41 项**，在下表标“命中”；全部尝试执行。其余补充完成核查相关的全部 `test-agent-goal-*`、媒体参数、文字范围与运行任务覆盖，共68项；没有执行 stk3-t2 指定的排除测试。

| 测试 | 来源 | 结果 | 退出码 | 证据 |
| --- | --- | --- | --- | --- |
| `test-agent-comfy-availability-guard.mjs` | 命中 | 通过 | 0 | [日志](logs/test-agent-comfy-availability-guard.log) |
| `test-agent-ctx-replay.mjs` | 命中 | 通过 | 0 | [日志](logs/test-agent-ctx-replay.log) |
| `test-agent-derived-evidence.mjs` | 命中 | 通过 | 0 | [日志](logs/test-agent-derived-evidence.log) |
| `test-agent-derived-grid-context.mjs` | 命中 | 通过 | 0 | [日志](logs/test-agent-derived-grid-context.log) |
| `test-agent-derived-local-chain-cutout-hybrid.mjs` | 命中 | 通过 | 0 | [日志](logs/test-agent-derived-local-chain-cutout-hybrid.log) |
| `test-agent-derived-local-chain-video.mjs` | 命中 | 通过 | 0 | [日志](logs/test-agent-derived-local-chain-video.log) |
| `test-agent-goal-answer-scope.mjs` | 命中 | 通过 | 0 | [日志](logs/test-agent-goal-answer-scope.log) |
| `test-agent-goal-append-scope.mjs` | 补充 | 失败（缺夹具） | 1 | [日志](logs/test-agent-goal-append-scope.log) |
| `test-agent-goal-asset-handle-observation.mjs` | 补充 | 通过 | 0 | [日志](logs/test-agent-goal-asset-handle-observation.log) |
| `test-agent-goal-board-criteria.mjs` | 命中 | 通过 | 0 | [日志](logs/test-agent-goal-board-criteria.log) |
| `test-agent-goal-catalog-scope.mjs` | 补充 | 通过 | 0 | [日志](logs/test-agent-goal-catalog-scope.log) |
| `test-agent-goal-complete-race.mjs` | 命中 | 通过 | 0 | [日志](logs/test-agent-goal-complete-race.log) |
| `test-agent-goal-context-budget.mjs` | 命中 | 通过 | 0 | [日志](logs/test-agent-goal-context-budget.log) |
| `test-agent-goal-context-continuation.mjs` | 补充 | 通过 | 0 | [日志](logs/test-agent-goal-context-continuation.log) |
| `test-agent-goal-context-resume.mjs` | 补充 | 通过 | 0 | [日志](logs/test-agent-goal-context-resume.log) |
| `test-agent-goal-context-size.mjs` | 命中 | 通过 | 0 | [日志](logs/test-agent-goal-context-size.log) |
| `test-agent-goal-correction-segment.mjs` | 补充 | 通过 | 0 | [日志](logs/test-agent-goal-correction-segment.log) |
| `test-agent-goal-decision-abandon.mjs` | 命中 | 通过 | 0 | [日志](logs/test-agent-goal-decision-abandon.log) |
| `test-agent-goal-decision-correction.mjs` | 补充 | 通过 | 0 | [日志](logs/test-agent-goal-decision-correction.log) |
| `test-agent-goal-decision-schema.mjs` | 补充 | 通过 | 0 | [日志](logs/test-agent-goal-decision-schema.log) |
| `test-agent-goal-delivery-finalization.mjs` | 命中 | 失败（缺夹具） | 1 | [日志](logs/test-agent-goal-delivery-finalization.log) |
| `test-agent-goal-delivery.mjs` | 补充 | 通过 | 0 | [日志](logs/test-agent-goal-delivery.log) |
| `test-agent-goal-evidence-facts.mjs` | 命中 | 通过 | 0 | [日志](logs/test-agent-goal-evidence-facts.log) |
| `test-agent-goal-evidence-guard-diag.mjs` | 补充 | 通过 | 0 | [日志](logs/test-agent-goal-evidence-guard-diag.log) |
| `test-agent-goal-integration.mjs` | 补充 | 通过 | 0 | [日志](logs/test-agent-goal-integration.log) |
| `test-agent-goal-known-decision-recovery.mjs` | 补充 | 失败（缺夹具） | 1 | [日志](logs/test-agent-goal-known-decision-recovery.log) |
| `test-agent-goal-known-stop-resume.mjs` | 补充 | 通过 | 0 | [日志](logs/test-agent-goal-known-stop-resume.log) |
| `test-agent-goal-layout-coverage.mjs` | 命中 | 通过 | 0 | [日志](logs/test-agent-goal-layout-coverage.log) |
| `test-agent-goal-layout-source-scope.mjs` | 命中 | 失败（缺夹具） | 1 | [日志](logs/test-agent-goal-layout-source-scope.log) |
| `test-agent-goal-lifecycle-host.mjs` | 命中 | 通过 | 0 | [日志](logs/test-agent-goal-lifecycle-host.log) |
| `test-agent-goal-local-model-scope.mjs` | 补充 | 通过 | 0 | [日志](logs/test-agent-goal-local-model-scope.log) |
| `test-agent-goal-media-evidence.mjs` | 命中 | 通过 | 0 | [日志](logs/test-agent-goal-media-evidence.log) |
| `test-agent-goal-model-context.mjs` | 补充 | 通过 | 0 | [日志](logs/test-agent-goal-model-context.log) |
| `test-agent-goal-multistep-delivery.mjs` | 命中 | 通过 | 0 | [日志](logs/test-agent-goal-multistep-delivery.log) |
| `test-agent-goal-observation-dispatch.mjs` | 补充 | 通过 | 0 | [日志](logs/test-agent-goal-observation-dispatch.log) |
| `test-agent-goal-preflight.mjs` | 补充 | 失败（缺夹具） | 1 | [日志](logs/test-agent-goal-preflight.log) |
| `test-agent-goal-process-facts.mjs` | 命中 | 通过 | 0 | [日志](logs/test-agent-goal-process-facts.log) |
| `test-agent-goal-production-loop.mjs` | 补充 | 通过 | 0 | [日志](logs/test-agent-goal-production-loop.log) |
| `test-agent-goal-prompt-preservation.mjs` | 补充 | 通过 | 0 | [日志](logs/test-agent-goal-prompt-preservation.log) |
| `test-agent-goal-quality-upstream.mjs` | 命中 | 通过 | 0 | [日志](logs/test-agent-goal-quality-upstream.log) |
| `test-agent-goal-quality.mjs` | 命中 | 通过 | 0 | [日志](logs/test-agent-goal-quality.log) |
| `test-agent-goal-read-receipt.mjs` | 命中 | 通过 | 0 | [日志](logs/test-agent-goal-read-receipt.log) |
| `test-agent-goal-recovery.mjs` | 补充 | 通过 | 0 | [日志](logs/test-agent-goal-recovery.log) |
| `test-agent-goal-review-facts.mjs` | 命中 | 通过 | 0 | [日志](logs/test-agent-goal-review-facts.log) |
| `test-agent-goal-review-scope.mjs` | 命中 | 通过 | 0 | [日志](logs/test-agent-goal-review-scope.log) |
| `test-agent-goal-rework-eligibility.mjs` | 补充 | 失败（缺夹具） | 1 | [日志](logs/test-agent-goal-rework-eligibility.log) |
| `test-agent-goal-shared-budget.mjs` | 补充 | 通过 | 0 | [日志](logs/test-agent-goal-shared-budget.log) |
| `test-agent-goal-stop-reason.mjs` | 命中 | 通过 | 0 | [日志](logs/test-agent-goal-stop-reason.log) |
| `test-agent-goal-supervisor.mjs` | 补充 | 通过 | 0 | [日志](logs/test-agent-goal-supervisor.log) |
| `test-agent-goal-text-row-role.mjs` | 命中 | 通过 | 0 | [日志](logs/test-agent-goal-text-row-role.log) |
| `test-agent-goal-tool-validate-preflight.mjs` | 补充 | 通过 | 0 | [日志](logs/test-agent-goal-tool-validate-preflight.log) |
| `test-agent-goal-w16f.mjs` | 命中 | 通过 | 0 | [日志](logs/test-agent-goal-w16f.log) |
| `test-agent-image-edit-rework.mjs` | 命中 | 通过 | 0 | [日志](logs/test-agent-image-edit-rework.log) |
| `test-agent-image-output-checks.mjs` | 命中 | 通过 | 0 | [日志](logs/test-agent-image-output-checks.log) |
| `test-agent-local-scope-models-signature.mjs` | 命中 | 通过 | 0 | [日志](logs/test-agent-local-scope-models-signature.log) |
| `test-agent-local-vision-capabilities.mjs` | 命中 | 通过 | 0 | [日志](logs/test-agent-local-vision-capabilities.log) |
| `test-agent-media-offline-chain.mjs` | 命中 | 通过 | 0 | [日志](logs/test-agent-media-offline-chain.log) |
| `test-agent-media-parameters.mjs` | 补充 | 通过 | 0 | [日志](logs/test-agent-media-parameters.log) |
| `test-agent-paid-enhance-chain.mjs` | 命中 | 通过 | 0 | [日志](logs/test-agent-paid-enhance-chain.log) |
| `test-agent-paid-lighting-chain.mjs` | 命中 | 通过 | 0 | [日志](logs/test-agent-paid-lighting-chain.log) |
| `test-agent-planreq-replay.mjs` | 命中 | 通过 | 0 | [日志](logs/test-agent-planreq-replay.log) |
| `test-agent-programmatic-delivery-evidence.mjs` | 命中 | 失败（缺夹具） | 1 | [日志](logs/test-agent-programmatic-delivery-evidence.log) |
| `test-agent-run-main-thread.mjs` | 命中 | 通过 | 0 | [日志](logs/test-agent-run-main-thread.log) |
| `test-agent-semantic-canvas-sections.mjs` | 命中 | 失败（缺夹具） | 1 | [日志](logs/test-agent-semantic-canvas-sections.log) |
| `test-agent-semantic-work-sections.mjs` | 命中 | 失败（缺夹具） | 1 | [日志](logs/test-agent-semantic-work-sections.log) |
| `test-agent-text-only-task-scope.mjs` | 补充 | 通过 | 0 | [日志](logs/test-agent-text-only-task-scope.log) |
| `test-negative-image-reconcile.mjs` | 命中 | 通过 | 0 | [日志](logs/test-negative-image-reconcile.log) |
| `test-run-task-coverage.mjs` | 补充 | 通过 | 0 | [日志](logs/test-run-task-coverage.log) |

## 需 Claude 在主仓补跑

以下九项只因工作区缺历史文件而失败；不伪造夹具、不降门槛、不修改 `scripts/qa/p18-integ-outside.json`。请在主仓具备真实历史文件时串行 `--normal` 补跑，或复制允许的真实夹具后重跑。

| 测试 | 本次首先遇到的缺件（相对工作区） | 退出码 |
| --- | --- | --- |
| `test-agent-goal-append-scope.mjs` | `work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/semantic-layout-native-source-before-tools.json` | 1 |
| `test-agent-goal-delivery-finalization.mjs` | `work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-bounded-layout-native-stopped-final.json` | 1 |
| `test-agent-goal-known-decision-recovery.mjs` | `work/agent-runs/20261027-autonomy-native-acceptance/native-7-durable-run.json` | 1 |
| `test-agent-goal-layout-source-scope.mjs` | `work/agent-runs/20261027-autonomy-native-acceptance/run-boot8-rework-result.json` | 1 |
| `test-agent-goal-preflight.mjs` | `work/agent-runs/20261027-autonomy-native-acceptance/preflight-scope.json` | 1 |
| `test-agent-goal-rework-eligibility.mjs` | `work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/run-bad-blocked-rework.json` | 1 |
| `test-agent-programmatic-delivery-evidence.mjs` | `work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-bounded-layout-native-stopped-final.json` | 1 |
| `test-agent-semantic-canvas-sections.mjs` | `work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-note-v13-structured-review-settled.json` | 1 |
| `test-agent-semantic-work-sections.mjs` | `work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/semantic-layout-native-source-before-tools.json` | 1 |

`test-agent-programmatic-delivery-evidence` 另外会读取 `revision-27b/semantic-layout-native-source-stopped-v15.json`、`revision-27b/layout-continuation-authorization.json` 以及 JSON 的 `fixtureAsset.path` 所指图片；当前在第一个缺件处停止，后续资产未在本工作区读取或验证。`test-agent-semantic-work-sections` 的 m1 夹具已可用，失败是后半段的 semantic-layout 历史案例缺件。

本轮未产生新增异步执行入口，不需要增加 `scripts/run-task-coverage.json` 登记；覆盖检查退出0。没有提出排除/预期失败登记增删。

## 清理

清理命令在执行前被执行策略拦截（`Rejected: blocked by policy`），未换工具或命令绕过。`work/build-cache/stk3-v3/` 中本轮 baseline、final、dist、red、green、green-final、node-compile-cache、npm-cache 仍保留；释放空间 **0 字节**。原始失败日志和真实夹具均保留。未删除共享 node_modules 或工作区目录。

## Git 暂存限制

按任务约定执行 `git add -A -- src scripts docs` 时退出128：`Unable to create G:/Project/momo智能画布/.git/worktrees/stk3-v3/index.lock: Permission denied`。未创建替代索引、未修改外部 Git 管理目录、未提交或推送；修改仍在本工作区的文件中，因此没有可供本轮查看的 cached diff。已查看 `git diff a64fcfb6` 并核验实际源文件与产物。QA 的 `logs` 目录命中仓库 `.gitignore:2`；主仓收取文件时须同时复制本目录的日志，或在具备正常索引权限的上下文将该证据目录显式纳入。
