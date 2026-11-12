# Agent 家族失败合并审计

原家族命令退出 **1**，保留 **181 通过 / 102 失败**。本文件逐项核对这 102 项与后续点名执行：**32 项实际复跑退出 0，67 项缺历史夹具，3 项已有基线问题，0 项未确定**。原 283 个结果的合并视图为 **213 已验证通过 / 70 未通过**。

这是原记录与修后同项实际复验的合并视图，**没有再次冷跑 Agent 家族，也不是完整同补丁回归**。原家族运行期间 `productUnchanged=false`，原始失败和日志不覆盖；新测试不额外加进原 283 项分母。不能将此合并视图写成家族命令退出 0。

原结果包含 281 个脚本以及 tsc、build 两项门禁。原记录见 [summary.json](summary.json)，完整元数据可从 [summary.full.json.gz](summary.full.json.gz) 回读，逐项 JSON 见 [final-merged-view.json](final-merged-view.json)。

原始缓存日志已完整压缩保存在 [完整日志 gzip](../task-logs.full.json.gz)，[日志索引](../task-logs-index.json) 记录每条原路径、字节和 SHA。本审计解压核对了全部 102 项原失败日志，逐项 JSON 也写明归档内位置；清理生成缓存后仍可回读。

前轮 [derived README](../../derived/README.md) 后文报告的真实合并基线为 206 通过 / 70 失败（67 缺历史夹具 + dev-checkpoint / reused-asset-delivery / video-duration-update 三项）。本工作区只有文档说明和可携带名单，没有那次原始家族 JSON/日志；因此不声称完成严格逐名基线比较，也不凭本轮同为 67+3 推定相同。

## 六项必要补验

为消除仍缺实际退出码的证据，直接复跑以下六项，各自保持原 300000ms 时限、原断言和离线边界，端口 2091–2096。全部实际退出 0；两个原超时项没有按旧日志末尾 PASS 或旧 child exit 0 计通过。

| 脚本 | 退出码 | 耗时 ms | 实际日志 |
| --- | ---: | ---: | --- |
| `test-agent-derived-local-chain.mjs` | 0 | 3612 | [test-agent-derived-local-chain.log](merged-rechecks/test-agent-derived-local-chain.log) |
| `test-agent-derived-local-chain-cutout-hybrid.mjs` | 0 | 1155 | [test-agent-derived-local-chain-cutout-hybrid.log](merged-rechecks/test-agent-derived-local-chain-cutout-hybrid.log) |
| `test-agent-derived-local-chain-video.mjs` | 0 | 1008 | [test-agent-derived-local-chain-video.log](merged-rechecks/test-agent-derived-local-chain-video.log) |
| `test-agent-recovery-known-terminal.mjs` | 0 | 333 | [test-agent-recovery-known-terminal.log](merged-rechecks/test-agent-recovery-known-terminal.log) |
| `test-agent-group-reference-turn-guard.mjs` | 0 | 7071 | [test-agent-group-reference-turn-guard.log](merged-rechecks/test-agent-group-reference-turn-guard.log) |
| `test-agent-ordered-image-text-group.mjs` | 0 | 13168 | [test-agent-ordered-image-text-group.log](merged-rechecks/test-agent-ordered-image-text-group.log) |

命令、时限、脚本摘要和实际退出码见 [summary.json](merged-rechecks/summary.json)。仅复制小型结果 JSON；生成的像素/持久状态夹具没有复制到 QA 目录。

## 已实际复跑通过的 32 项

| 原失败项 | 后续退出码 | 可核查执行证据 |
| --- | ---: | --- |
| `tsc` | 0 | [commands-final.json](../commands-final.json)`/commands/0`；[已归档日志索引](../task-logs-index.json) |
| `test-agent-comfy-availability-guard.mjs` | 0 | [final-summary.json](../stub-fixes-parts/final-summary.json)`/results/5`；[日志](../stub-fixes-parts/test-agent-comfy-availability-guard/run.log) |
| `test-agent-derived-local-chain-cutout-hybrid.mjs` | 0 | [summary.json](merged-rechecks/summary.json)`/results/1`；[日志](merged-rechecks/test-agent-derived-local-chain-cutout-hybrid.log) |
| `test-agent-derived-local-chain-video.mjs` | 0 | [summary.json](merged-rechecks/summary.json)`/results/2`；[日志](merged-rechecks/test-agent-derived-local-chain-video.log) |
| `test-agent-derived-local-chain.mjs` | 0 | [summary.json](merged-rechecks/summary.json)`/results/0`；[日志](merged-rechecks/test-agent-derived-local-chain.log) |
| `test-agent-derived-output-signature.mjs` | 0 | [summary.json](../independent/summary.json)`/tests/11`；[日志](../independent/test-agent-derived-output-signature/command.log) |
| `test-agent-derived-plan.mjs` | 0 | [summary.json](../independent/summary.json)`/tests/7`；[日志](../independent/test-agent-derived-plan/command.log) |
| `test-agent-goal-asset-handle-observation.mjs` | 0 | [summary.json](../stub-fixes/summary.json)`/actualExecution/rows/2`；[日志](../stub-fixes/test-agent-goal-asset-handle-observation/command.log) |
| `test-agent-goal-catalog-scope.mjs` | 0 | [summary.json](../independent/summary.json)`/tests/14`；[日志](../independent/test-agent-goal-catalog-scope/command.log) |
| `test-agent-goal-context-budget.mjs` | 0 | [summary.json](../stub-fixes/summary.json)`/actualExecution/rows/3`；[日志](../stub-fixes/test-agent-goal-context-budget/command.log) |
| `test-agent-goal-context-continuation.mjs` | 0 | [summary.json](../stub-fixes/summary.json)`/actualExecution/rows/4`；[日志](../stub-fixes/test-agent-goal-context-continuation/command.log) |
| `test-agent-goal-context-resume.mjs` | 0 | [summary.json](../stub-fixes/summary.json)`/actualExecution/rows/5`；[日志](../stub-fixes/test-agent-goal-context-resume/command.log) |
| `test-agent-goal-context-size.mjs` | 0 | [summary.json](../stub-fixes/summary.json)`/actualExecution/rows/6`；[日志](../stub-fixes/test-agent-goal-context-size/command.log) |
| `test-agent-goal-decision-schema.mjs` | 0 | [summary.json](../stub-fixes/summary.json)`/actualExecution/rows/9`；[日志](../stub-fixes/test-agent-goal-decision-schema/command.log) |
| `test-agent-goal-known-stop-resume.mjs` | 0 | [summary.json](../stub-fixes/summary.json)`/actualExecution/rows/10`；[日志](../stub-fixes/test-agent-goal-known-stop-resume/command.log) |
| `test-agent-goal-layout-coverage.mjs` | 0 | [summary.json](../stub-fixes/summary.json)`/actualExecution/rows/11`；[日志](../stub-fixes/test-agent-goal-layout-coverage/command.log) |
| `test-agent-goal-lifecycle-host.mjs` | 0 | [final-summary.json](../stub-fixes-parts/final-summary.json)`/results/1`；[日志](../stub-fixes-parts/test-agent-goal-lifecycle-host/run.log) |
| `test-agent-goal-model-context.mjs` | 0 | [summary.json](../stub-fixes/summary.json)`/actualExecution/rows/13`；[日志](../stub-fixes/test-agent-goal-model-context/command.log) |
| `test-agent-goal-production-loop.mjs` | 0 | [summary.json](../stub-fixes/summary.json)`/actualExecution/rows/15`；[日志](../stub-fixes/test-agent-goal-production-loop/command.log) |
| `test-agent-goal-w16f.mjs` | 0 | [summary.json](../independent/summary.json)`/tests/15`；[日志](../independent/test-agent-goal-w16f/command.log) |
| `test-agent-group-reference-turn-guard.mjs` | 0 | [summary.json](merged-rechecks/summary.json)`/results/4`；[日志](merged-rechecks/test-agent-group-reference-turn-guard.log) |
| `test-agent-image-count.mjs` | 0 | [summary.json](../stub-fixes-video/summary.json)`/tests/2`；[结果](../stub-fixes-video/image-count.json) |
| `test-agent-image-edit-rework.mjs` | 0 | [final-summary.json](../stub-fixes-parts/final-summary.json)`/results/4`；[日志](../stub-fixes-parts/test-agent-image-edit-rework/final.log) |
| `test-agent-ordered-image-text-group.mjs` | 0 | [summary.json](merged-rechecks/summary.json)`/results/5`；[日志](merged-rechecks/test-agent-ordered-image-text-group.log) |
| `test-agent-produced-group-video-frames.mjs` | 0 | [summary.json](../stub-fixes-video/summary.json)`/tests/3`；[结果](../stub-fixes-video/produced-group-video-frames.json) |
| `test-agent-read-output-preflight.mjs` | 0 | [summary.json](../stub-fixes/summary.json)`/actualExecution/rows/18`；[日志](../stub-fixes/test-agent-read-output-preflight/command.log) |
| `test-agent-recovery-known-terminal.mjs` | 0 | [summary.json](merged-rechecks/summary.json)`/results/3`；[日志](merged-rechecks/test-agent-recovery-known-terminal.log) |
| `test-agent-rework-cas.mjs` | 0 | [summary.json](../stub-fixes-video/summary.json)`/tests/4`；[结果](../stub-fixes-video/rework-cas.json) |
| `test-agent-rework-scope-preservation.mjs` | 0 | [summary.json](../stub-fixes-video/summary.json)`/tests/5`；[结果](../stub-fixes-video/rework-scope-preservation.json) |
| `test-agent-runtime-conversation-guards.mjs` | 0 | [summary.json](../stub-fixes-video/summary.json)`/tests/6`；[结果](../stub-fixes-video/runtime-conversation-guards.json) |
| `test-agent-video-duration-policy.mjs` | 0 | [summary.json](../stub-fixes-video/summary.json)`/tests/1`；[结果](../stub-fixes-video/video-duration-policy.json) |
| `test-agent-video-plan-options.mjs` | 0 | [summary.json](../stub-fixes-video/summary.json)`/tests/0`；[结果](../stub-fixes-video/video-plan-options.json) |

## 缺历史夹具的 67 项

这些脚本的实际退出码仍为 1，不能记作测试通过。下列路径均在本工作区内核对为不存在；只读历史输入未补造，相关桩修复后仍缺夹具的项也如实保留。每项原始日志位置、摘要、缺失路径及后续执行证据保存在合并 JSON。

| 脚本 | 缺失的具体夹具（工作区相对路径） |
| --- | --- |
| `test-agent-append-landing-consistency.mjs` | `work/agent-runs/20261103-codex-runtime/fixtures/codex-run-unlanded-append.json` |
| `test-agent-append-landing-ready-entry.mjs` | `work/agent-runs/20261103-codex-runtime/fixtures/codex-run-unlanded-append.json` |
| `test-agent-arrange-precondition.mjs` | `work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run6-arrange.json` |
| `test-agent-asset-handle-recovery.mjs` | `work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-disposition-tools-first.json` |
| `test-agent-bible-current-source-contract.mjs` | `work/agent-runs/20261026-scene-authorized-continuation/native/actual-completed.json` |
| `test-agent-comfy-policy-confirm.mjs` | `work/agent-runs/20261025-h3-canonical-repair/native/failure-state.json` |
| `test-agent-content-contracts.mjs` | `work/agent-runs/20261017-ollama-recovery/goal-original-selected-image.txt` |
| `test-agent-conversation-adopt-current.mjs` | `work/agent-runs/20261018-v2-open-source/transitive-output-worker/test-transitive-output.mjs` |
| `test-agent-conversation-media-recovery.mjs` | `work/agent-runs/20261018-v2-open-source/video-duration-fixture.mjs` |
| `test-agent-conversation-review-resume.mjs` | `work/agent-runs/20261017-t16-unattended/round-2/second-storyboard-rejection-before.json` |
| `test-agent-design-delivery-lifecycle.mjs` | `work/agent-runs/20261025-design-conversation/variant-native-resumed/normal-reopen-state.json` |
| `test-agent-design-variant-rework.mjs` | `work/agent-runs/20261025-design-conversation/native-scope-fixed/actual-result.json` |
| `test-agent-execution-local-scope.mjs` | `work/agent-runs/20261025-h3-canonical-repair/native-policy-ledger/failure-state.json` |
| `test-agent-explanation-contract.mjs` | `work/agent-runs/20261027-autonomy-native-acceptance/isolated-content-explanation/work/revision27b-fixture.json` |
| `test-agent-explanation-review-schema-integration.mjs` | `work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-note-v13-structured-review-settled.json` |
| `test-agent-explanation-review-schema.mjs` | `work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-note-v13-structured-review-settled.json` |
| `test-agent-explanation-review-scope.mjs` | `work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-note-v12-review-false.json` |
| `test-agent-feed-known-preflight.mjs` | `work/agent-runs/20261027-autonomy-native-acceptance/run-boot8-before-continuation.json` |
| `test-agent-field-length-repair-source.mjs` | `work/agent-runs/20261026-ollama-recovery/scene-length-final/actual-completed.json` |
| `test-agent-field-length-schema.mjs` | `work/agent-runs/20261026-ollama-recovery/scene-length-final/actual-completed.json` |
| `test-agent-field-length.mjs` | `work/agent-runs/20261026-ollama-recovery/original-scene-resumed/actual-completed.json` |
| `test-agent-generic-text-body.mjs` | `work/agent-runs/20261028-backlog-completion/native/a1-progress-3.json` |
| `test-agent-goal-answer-scope.mjs` | `work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run3-after-answers.json` |
| `test-agent-goal-append-scope.mjs` | `work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/semantic-layout-native-source-before-tools.json` |
| `test-agent-goal-board-criteria.mjs` | `work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run5-board-criterion.json` |
| `test-agent-goal-complete-race.mjs` | `work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run8-complete-race.json` |
| `test-agent-goal-correction-segment.mjs` | `work/agent-runs/20261102-m1-resume/fixtures/m1-correction-limit-20261103.json` |
| `test-agent-goal-decision-abandon.mjs` | `work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run8-decision-cancel.json` |
| `test-agent-goal-delivery-finalization.mjs` | `work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-bounded-layout-native-stopped-final.json` |
| `test-agent-goal-evidence-facts.mjs` | `work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run5-final.json` |
| `test-agent-goal-known-decision-recovery.mjs` | `work/agent-runs/20261027-autonomy-native-acceptance/native-7-durable-run.json` |
| `test-agent-goal-layout-source-scope.mjs` | `work/agent-runs/20261027-autonomy-native-acceptance/run-boot8-rework-result.json` |
| `test-agent-goal-media-evidence.mjs` | `work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run5-evidence.json` |
| `test-agent-goal-observation-dispatch.mjs` | `work/agent-runs/20261102-m1-resume/fixtures/m1-arrange-unknown-20261103.json` |
| `test-agent-goal-preflight.mjs` | `work/agent-runs/20261027-autonomy-native-acceptance/preflight-scope.json` |
| `test-agent-goal-process-facts.mjs` | `work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run8-process.json` |
| `test-agent-goal-prompt-preservation.mjs` | `work/agent-runs/20261025-authorized-real-acceptance/p0/actual-result.json` |
| `test-agent-goal-quality-upstream.mjs` | `work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run4-unverified.json` |
| `test-agent-goal-read-receipt.mjs` | `work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run5-paused.json` |
| `test-agent-goal-review-facts.mjs` | `work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run7-review.json` |
| `test-agent-goal-review-scope.mjs` | `work/agent-runs/20261102-m1-resume/fixtures/m1-stopped-20261103.json` |
| `test-agent-goal-rework-eligibility.mjs` | `work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/run-bad-blocked-rework.json` |
| `test-agent-goal-text-row-role.mjs` | `work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run8-text-rows.json` |
| `test-agent-goal-tool-validate-preflight.mjs` | `work/agent-runs/20261102-m1-resume/fixtures/m1-arrange-unknown-20261103.json` |
| `test-agent-h3-full-rework.mjs` | `work/agent-runs/20261025-h3-canonical-repair/canonical-shot2.txt` |
| `test-agent-input-group-policy-continuity.mjs` | `work/agent-runs/20261019-assistant-convergence/parameter-group-chat-live-actual/returned.json` |
| `test-agent-layer-group.mjs` | `work/agent-runs/20261021-group-layer-members/ordinary-scope.json` |
| `test-agent-local-execution-scope.mjs` | `work/agent-runs/20261028-backlog-completion/m1/native/inspect-m1.mjs` |
| `test-agent-local-scope-models-signature.mjs` | `work/agent-runs/20261102-m1-resume/fixtures/m1-native-state.json` |
| `test-agent-manual-group-bindings.mjs` | `work/agent-runs/20261018-v2-open-source/group-cascade-worker/test-group-cascade.mjs` |
| `test-agent-manual-preserved-output.mjs` | `work/agent-runs/20261025-gallery-pair-native/tail-recovery/initial-read.json` |
| `test-agent-output-revalidation.mjs` | `work/agent-runs/20261025-comfy-candidates-native/initial-read.json` |
| `test-agent-output-source-identity.mjs` | `work/agent-runs/20261026-unbounded-p0p1/comfy-mixed-native/native-recovery-finish/real-mixed-result.json` |
| `test-agent-programmatic-delivery-evidence.mjs` | `work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-bounded-layout-native-stopped-final.json` |
| `test-agent-replacement-source-paths.mjs` | `work/agent-runs/20261026-unbounded-p0p1/kimi-output-identity/review-fixtures/26_bput-e2.png` |
| `test-agent-run-feed-delivery-view.mjs` | `work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-bounded-layout-native-stopped-final.json` |
| `test-agent-script-default-review-resume.mjs` | `work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/run-default-review-false-failure.json` |
| `test-agent-script-narrative-review.mjs` | `work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/run-native-script-recheck-rejected.json` |
| `test-agent-semantic-canvas-sections.mjs` | `work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-note-v13-structured-review-settled.json` |
| `test-agent-semantic-work-sections.mjs` | `work/agent-runs/20261102-m1-resume/fixtures/m1-native-state.json` |
| `test-agent-text-count-scope.mjs` | `work/agent-runs/20261017-ollama-recovery/goal-original-selected-image.txt` |
| `test-agent-text-feedback-scope.mjs` | `work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-note-v13-structured-review-settled.json` |
| `test-agent-text-field-repair.mjs` | `work/agent-runs/20261017-t16-unattended/round-2/second-storyboard-rejection-before.json` |
| `test-agent-text-length-source-scope.mjs` | `work/agent-runs/20261027-autonomy-native-acceptance/run-boot8-rework-result.json` |
| `test-agent-text-no-output-checkpoint.mjs` | `work/agent-runs/20261026-ollama-recovery/original-scene/failure-state.json` |
| `test-agent-text-only-task-scope.mjs` | `work/agent-runs/20261017-ollama-recovery/goal-original-selected-image.txt` |
| `test-agent-text-review-upstream.mjs` | `work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-note-two-reviews-failed.json` |

## 已知基线问题的 3 项

| 脚本 | 实际退出码 | 当前错误与基线依据 |
| --- | ---: | --- |
| `test-agent-dev-checkpoint.mjs` | 1 | 已知基线问题：原项目标记/主规范摘要校验失败；`Error: 不是已确认V2主规范的原项目` |
| `test-agent-reused-asset-delivery.mjs` | 1 | 已知基线问题：缺少本次真实原生配置的脱敏目录快照；`AssertionError [ERR_ASSERTION]: 需要本次真实原生配置的脱敏目录快照` |
| `test-agent-video-duration-update.mjs` | 1 | 已知基线问题：readAgentFixture 对 URL 参数使用 path.resolve，触发既有类型错误；`TypeError [ERR_INVALID_ARG_TYPE]: The "paths[0]" argument must be of type string. Received an instance of URL` |

## 新链路与后续记录

多阶段链路早期独立复验的 1 项失败仍保存在 independent/summary.json；最终 70 项链路检查及 16 项人工提问检查分别在 final-key-checks 实际退出 0。拒绝、坏输出、费用未知、已提交未知是预期的负例，不能将用例中节点 failed/needs_review 当成脚本失败。

| 脚本 | 退出码 | 后续执行/结果 |
| --- | ---: | --- |
| `test-agent-multi-chain.mjs` | 0 | [summary.json](../final-key-checks/summary.json)；70 项检查 |
| `test-agent-multi-human.mjs` | 0 | [summary.json](../final-key-checks/summary.json)；16 项检查 |
| `test-agent-multi-runtime.mjs` | 0 | [commands-final.json](../commands-final.json)；6 项检查 |
| `test-agent-multi-text-contract.mjs` | 0 | [summary.json](../independent-final/text/summary.json)；11 项检查 |
| `test-agent-multi-native.mjs` | 0 | [summary.json](../independent/summary.json)；11 项检查 |
| `test-agent-multi-native-pixels.mjs` | 0 | [summary.json](../native-pixels/summary.json)；14 项检查 |
| `test-agent-multi-parts.mjs` | 0 | [final-command.json](../parts/final-command.json) |
| `test-agent-multi-preset.mjs` | 0 | [原实际执行](summary.json)`/results/187`；9 项检查 |

审计仅复用了上述证据并额外运行六个点名离线脚本，未发真实模型请求，未运行真实 GPU、ComfyUI、OCR/Python、网络或原生 MOMO。没有修改生产代码、原测试断言或预期失败登记。Claude 仍需在主仓补齐缺失夹具、处理三项既有问题后安排统一回归；真实会员额度、原生桌面与导出验收按本任务总 README 补跑。
