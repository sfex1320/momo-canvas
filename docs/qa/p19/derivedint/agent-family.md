# Agent家族逐项复核

原家族命令退出1：190 passed、86 failed、0 expected-failure，含tsc/build两项。原始记录保持不变。

35项点名复核另加tsc/build共37 passed，退出0；12项原超时均按原时限真实复跑退出0。2项Chrome端口失败另行在合法QA端口复跑通过，预算与layout桩修复亦实跑通过。

合并逐项视图：206 passed、70 failed、0 expected-failure；这不是第二次家族冷跑的结果。

当前未解决：67项历史夹具缺失及3项既有工作区/脱敏配置/URL类型问题。旧74项名称JSON未带入，本轮不能完成历史清单逐名比对。以下名单作为可携带的本轮记录保留，避免再次只剩总数。

| 测试 | 类别 | 退出码 | 错误 |
|---|---|---:|---|
| test-agent-append-landing-consistency.mjs | missing-fixture | 1 | Error: 缺少夹具：G:\Project\momo-wt\p19-derived2\work\agent-runs\20261103-codex-runtime\fixtures\codex-run-unlanded-append.json |
| test-agent-append-landing-ready-entry.mjs | missing-fixture | 1 | Error: 缺少夹具：G:\Project\momo-wt\p19-derived2\work\agent-runs\20261103-codex-runtime\fixtures\codex-run-unlanded-append.json |
| test-agent-arrange-precondition.mjs | missing-fixture | 1 | Error: 缺少夹具：G:\Project\momo-wt\p19-derived2\work\agent-runs\20261103-codex-runtime\fixtures\agent-runtime-run6-arrange.json |
| test-agent-asset-handle-recovery.mjs | missing-fixture | 1 | Error: 缺少夹具：G:\Project\momo-wt\p19-derived2\work\agent-runs\20261027-autonomy-native-acceptance\revision-27b\operation-snapshot-disposition-tools-first.json |
| test-agent-bible-current-source-contract.mjs | missing-fixture | 1 | Error: 缺少夹具：G:\Project\momo-wt\p19-derived2\work\agent-runs\20261026-scene-authorized-continuation\native\actual-completed.json |
| test-agent-comfy-policy-confirm.mjs | missing-fixture | 1 | Error: 缺少夹具：G:\Project\momo-wt\p19-derived2\work\agent-runs\20261025-h3-canonical-repair\native\failure-state.json |
| test-agent-content-contracts.mjs | missing-fixture | 1 | Error: 缺少夹具：G:\Project\momo-wt\p19-derived2\work\agent-runs\20261017-ollama-recovery\goal-original-selected-image.txt |
| test-agent-conversation-adopt-current.mjs | missing-fixture | 1 | Error: 缺少夹具：G:\Project\momo-wt\p19-derived2\work\agent-runs\20261018-v2-open-source\transitive-output-worker\test-transitive-output.mjs |
| test-agent-conversation-media-recovery.mjs | missing-fixture | 1 | Error: 缺少夹具：G:\Project\momo-wt\p19-derived2\work\agent-runs\20261018-v2-open-source\video-duration-fixture.mjs |
| test-agent-conversation-review-resume.mjs | missing-fixture | 1 | Error: 缺少夹具：G:\Project\momo-wt\p19-derived2\work\agent-runs\20261017-t16-unattended\round-2\second-storyboard-rejection-before.json |
| test-agent-design-delivery-lifecycle.mjs | missing-fixture | 1 | Error: 缺少夹具：G:\Project\momo-wt\p19-derived2\work\agent-runs\20261025-design-conversation\variant-native-resumed\normal-reopen-state.json |
| test-agent-design-variant-rework.mjs | missing-fixture | 1 | Error: 缺少夹具：G:\Project\momo-wt\p19-derived2\work\agent-runs\20261025-design-conversation\native-scope-fixed\actual-result.json |
| test-agent-dev-checkpoint.mjs | other | 1 | Error: 不是已确认V2主规范的原项目 |
| test-agent-execution-local-scope.mjs | missing-fixture | 1 | Error: 缺少夹具：G:\Project\momo-wt\p19-derived2\work\agent-runs\20261025-h3-canonical-repair\native-policy-ledger\failure-state.json |
| test-agent-explanation-contract.mjs | missing-fixture | 1 | Error: 缺少夹具：G:\Project\momo-wt\p19-derived2\work\agent-runs\20261027-autonomy-native-acceptance\isolated-content-explanation\work\revision27b-fixture.json |
| test-agent-explanation-review-schema-integration.mjs | missing-fixture | 1 | Error: 缺少夹具：G:\Project\momo-wt\p19-derived2\work\agent-runs\20261027-autonomy-native-acceptance\revision-27b\operation-snapshot-note-v13-structured-review-settled.json |
| test-agent-explanation-review-schema.mjs | missing-fixture | 1 | Error: 缺少夹具：G:\Project\momo-wt\p19-derived2\work\agent-runs\20261027-autonomy-native-acceptance\revision-27b\operation-snapshot-note-v13-structured-review-settled.json |
| test-agent-explanation-review-scope.mjs | missing-fixture | 1 | Error: 缺少夹具：G:\Project\momo-wt\p19-derived2\work\agent-runs\20261027-autonomy-native-acceptance\revision-27b\operation-snapshot-note-v12-review-false.json |
| test-agent-feed-known-preflight.mjs | missing-fixture | 1 | Error: ENOENT: no such file or directory, open 'G:\Project\momo-wt\p19-derived2\work\agent-runs\20261027-autonomy-native-acceptance\run-boot8-before-continuation.json' |
| test-agent-field-length-repair-source.mjs | missing-fixture | 1 | Error: 缺少夹具：G:\Project\momo-wt\p19-derived2\work\agent-runs\20261026-ollama-recovery\scene-length-final\actual-completed.json |
| test-agent-field-length-schema.mjs | missing-fixture | 1 | Error: 缺少夹具：G:\Project\momo-wt\p19-derived2\work\agent-runs\20261026-ollama-recovery\scene-length-final\actual-completed.json |
| test-agent-field-length.mjs | missing-fixture | 1 | Error: 缺少夹具：G:\Project\momo-wt\p19-derived2\work\agent-runs\20261026-ollama-recovery\original-scene-resumed\actual-completed.json |
| test-agent-generic-text-body.mjs | missing-fixture | 1 | Error: 缺少夹具：G:\Project\momo-wt\p19-derived2\work\agent-runs\20261028-backlog-completion\native\a1-progress-3.json |
| test-agent-goal-answer-scope.mjs | missing-fixture | 1 | Error: 缺少夹具：G:\Project\momo-wt\p19-derived2\work\agent-runs\20261103-codex-runtime\fixtures\agent-runtime-run3-after-answers.json |
| test-agent-goal-append-scope.mjs | missing-fixture | 1 | Error: ENOENT: no such file or directory, open 'G:\Project\momo-wt\p19-derived2\work\agent-runs\20261027-autonomy-native-acceptance\revision-27b\semantic-layout-native-source-before-tools.json' |
| test-agent-goal-board-criteria.mjs | missing-fixture | 1 | Error: 缺少夹具：G:\Project\momo-wt\p19-derived2\work\agent-runs\20261103-codex-runtime\fixtures\agent-runtime-run5-board-criterion.json |
| test-agent-goal-complete-race.mjs | missing-fixture | 1 | Error: 缺少夹具：G:\Project\momo-wt\p19-derived2\work\agent-runs\20261103-codex-runtime\fixtures\agent-runtime-run8-complete-race.json |
| test-agent-goal-correction-segment.mjs | missing-fixture | 1 | Error: 缺少夹具：G:\Project\momo-wt\p19-derived2\work\agent-runs\20261102-m1-resume\fixtures\m1-correction-limit-20261103.json |
| test-agent-goal-decision-abandon.mjs | missing-fixture | 1 | Error: 缺少夹具：G:\Project\momo-wt\p19-derived2\work\agent-runs\20261103-codex-runtime\fixtures\agent-runtime-run8-decision-cancel.json |
| test-agent-goal-delivery-finalization.mjs | missing-fixture | 1 | 缺少夹具：G:\\Project\\momo-wt\\p19-derived2\\work\\agent-runs\\20261027-autonomy-native-acceptance\\revision-27b\\operation-snapshot-bounded-layout-native-stopped-final.json |
| test-agent-goal-evidence-facts.mjs | missing-fixture | 1 | Error: 缺少夹具：G:\Project\momo-wt\p19-derived2\work\agent-runs\20261103-codex-runtime\fixtures\agent-runtime-run5-final.json |
| test-agent-goal-known-decision-recovery.mjs | missing-fixture | 1 | Error: 缺少夹具：G:\Project\momo-wt\p19-derived2\work\agent-runs\20261027-autonomy-native-acceptance\native-7-durable-run.json |
| test-agent-goal-layout-source-scope.mjs | missing-fixture | 1 | Error: 缺少夹具：G:\Project\momo-wt\p19-derived2\work\agent-runs\20261027-autonomy-native-acceptance\run-boot8-rework-result.json |
| test-agent-goal-media-evidence.mjs | missing-fixture | 1 | Error: 缺少夹具：G:\Project\momo-wt\p19-derived2\work\agent-runs\20261103-codex-runtime\fixtures\agent-runtime-run5-evidence.json |
| test-agent-goal-observation-dispatch.mjs | missing-fixture | 1 | Error: 缺少夹具：G:\Project\momo-wt\p19-derived2\work\agent-runs\20261102-m1-resume\fixtures\m1-arrange-unknown-20261103.json |
| test-agent-goal-preflight.mjs | missing-fixture | 1 | Error: 缺少夹具：G:\Project\momo-wt\p19-derived2\work\agent-runs\20261027-autonomy-native-acceptance\preflight-scope.json |
| test-agent-goal-process-facts.mjs | missing-fixture | 1 | Error: 缺少夹具：G:\Project\momo-wt\p19-derived2\work\agent-runs\20261103-codex-runtime\fixtures\agent-runtime-run8-process.json |
| test-agent-goal-prompt-preservation.mjs | missing-fixture | 1 | Error: 缺少夹具：G:\Project\momo-wt\p19-derived2\work\agent-runs\20261025-authorized-real-acceptance\p0\actual-result.json |
| test-agent-goal-quality-upstream.mjs | missing-fixture | 1 | Error: 缺少夹具：G:\Project\momo-wt\p19-derived2\work\agent-runs\20261103-codex-runtime\fixtures\agent-runtime-run4-unverified.json |
| test-agent-goal-read-receipt.mjs | missing-fixture | 1 | Error: 缺少夹具：G:\Project\momo-wt\p19-derived2\work\agent-runs\20261103-codex-runtime\fixtures\agent-runtime-run5-paused.json |
| test-agent-goal-review-facts.mjs | missing-fixture | 1 | Error: 缺少夹具：G:\Project\momo-wt\p19-derived2\work\agent-runs\20261103-codex-runtime\fixtures\agent-runtime-run7-review.json |
| test-agent-goal-review-scope.mjs | missing-fixture | 1 | Error: 缺少夹具：G:\Project\momo-wt\p19-derived2\work\agent-runs\20261102-m1-resume\fixtures\m1-stopped-20261103.json |
| test-agent-goal-rework-eligibility.mjs | missing-fixture | 1 | Error: 缺少夹具：G:\Project\momo-wt\p19-derived2\work\agent-runs\20261027-autonomy-native-acceptance\revision-27b\run-bad-blocked-rework.json |
| test-agent-goal-text-row-role.mjs | missing-fixture | 1 | Error: 缺少夹具：G:\Project\momo-wt\p19-derived2\work\agent-runs\20261103-codex-runtime\fixtures\agent-runtime-run8-text-rows.json |
| test-agent-goal-tool-validate-preflight.mjs | missing-fixture | 1 | Error: 缺少夹具：G:\Project\momo-wt\p19-derived2\work\agent-runs\20261102-m1-resume\fixtures\m1-arrange-unknown-20261103.json |
| test-agent-h3-full-rework.mjs | missing-fixture | 1 | Error: 缺少夹具：G:\Project\momo-wt\p19-derived2\work\agent-runs\20261025-h3-canonical-repair\canonical-shot2.txt |
| test-agent-input-group-policy-continuity.mjs | missing-fixture | 1 | Error: 缺少夹具：G:\\Project\\momo-wt\\p19-derived2\\work\\agent-runs\\20261019-assistant-convergence\\parameter-group-chat-live-actual\\returned.json |
| test-agent-layer-group.mjs | missing-fixture | 1 | Error: ENOENT: no such file or directory, open 'G:\\Project\\momo-wt\\p19-derived2\\work\\agent-runs\\20261021-group-layer-members\\ordinary-scope.json' |
| test-agent-local-execution-scope.mjs | missing-fixture | 1 | Error: 缺少夹具：G:\Project\momo-wt\p19-derived2\work\agent-runs\20261028-backlog-completion\m1\native\inspect-m1.mjs |
| test-agent-local-scope-models-signature.mjs | missing-fixture | 1 | Error: 缺少夹具：G:\Project\momo-wt\p19-derived2\work\agent-runs\20261102-m1-resume\fixtures\m1-native-state.json |
| test-agent-manual-group-bindings.mjs | missing-fixture | 1 | Error: 缺少夹具：G:\Project\momo-wt\p19-derived2\work\agent-runs\20261018-v2-open-source\group-cascade-worker\test-group-cascade.mjs |
| test-agent-manual-preserved-output.mjs | missing-fixture | 1 | Error: 缺少夹具：G:\Project\momo-wt\p19-derived2\work\agent-runs\20261025-gallery-pair-native\tail-recovery\initial-read.json |
| test-agent-output-revalidation.mjs | missing-fixture | 1 | Error: 缺少夹具：G:\Project\momo-wt\p19-derived2\work\agent-runs\20261025-comfy-candidates-native\initial-read.json |
| test-agent-output-source-identity.mjs | missing-fixture | 1 | Error: 缺少夹具：G:\Project\momo-wt\p19-derived2\work\agent-runs\20261026-unbounded-p0p1\comfy-mixed-native\native-recovery-finish\real-mixed-result.json |
| test-agent-programmatic-delivery-evidence.mjs | missing-fixture | 1 | Error: 缺少夹具：G:\Project\momo-wt\p19-derived2\work\agent-runs\20261027-autonomy-native-acceptance\revision-27b\operation-snapshot-bounded-layout-native-stopped-final.json |
| test-agent-replacement-source-paths.mjs | missing-fixture | 1 | Error: 缺少夹具：G:\Project\momo-wt\p19-derived2\work\agent-runs\20261026-unbounded-p0p1\kimi-output-identity\review-fixtures\26_bput-e2.png |
| test-agent-reused-asset-delivery.mjs | other | 1 | AssertionError [ERR_ASSERTION]: 需要本次真实原生配置的脱敏目录快照 |
| test-agent-run-feed-delivery-view.mjs | missing-fixture | 1 | Error: 缺少夹具：G:\Project\momo-wt\p19-derived2\work\agent-runs\20261027-autonomy-native-acceptance\revision-27b\operation-snapshot-bounded-layout-native-stopped-final.json |
| test-agent-script-default-review-resume.mjs | missing-fixture | 1 | Error: 缺少夹具：G:\Project\momo-wt\p19-derived2\work\agent-runs\20261027-autonomy-native-acceptance\revision-27b\run-default-review-false-failure.json |
| test-agent-script-narrative-review.mjs | missing-fixture | 1 | Error: 缺少夹具：G:\Project\momo-wt\p19-derived2\work\agent-runs\20261027-autonomy-native-acceptance\revision-27b\run-native-script-recheck-rejected.json |
| test-agent-semantic-canvas-sections.mjs | missing-fixture | 1 | Error: 缺少夹具：G:\Project\momo-wt\p19-derived2\work\agent-runs\20261027-autonomy-native-acceptance\revision-27b\operation-snapshot-note-v13-structured-review-settled.json |
| test-agent-semantic-work-sections.mjs | missing-fixture | 1 | Error: 缺少夹具：G:\Project\momo-wt\p19-derived2\work\agent-runs\20261102-m1-resume\fixtures\m1-native-state.json |
| test-agent-text-count-scope.mjs | missing-fixture | 1 | Error: 缺少夹具：G:\Project\momo-wt\p19-derived2\work\agent-runs\20261017-ollama-recovery\goal-original-selected-image.txt |
| test-agent-text-feedback-scope.mjs | missing-fixture | 1 | Error: 缺少夹具：G:\Project\momo-wt\p19-derived2\work\agent-runs\20261027-autonomy-native-acceptance\revision-27b\operation-snapshot-note-v13-structured-review-settled.json |
| test-agent-text-field-repair.mjs | missing-fixture | 1 | Error: 缺少夹具：G:\Project\momo-wt\p19-derived2\work\agent-runs\20261017-t16-unattended\round-2\second-storyboard-rejection-before.json |
| test-agent-text-length-source-scope.mjs | missing-fixture | 1 | Error: 缺少夹具：G:\Project\momo-wt\p19-derived2\work\agent-runs\20261027-autonomy-native-acceptance\run-boot8-rework-result.json |
| test-agent-text-no-output-checkpoint.mjs | missing-fixture | 1 | Error: 缺少夹具：G:\Project\momo-wt\p19-derived2\work\agent-runs\20261026-ollama-recovery\original-scene\failure-state.json |
| test-agent-text-only-task-scope.mjs | missing-fixture | 1 | Error: 缺少夹具：G:\Project\momo-wt\p19-derived2\work\agent-runs\20261017-ollama-recovery\goal-original-selected-image.txt |
| test-agent-text-review-upstream.mjs | missing-fixture | 1 | Error: 缺少夹具：G:\Project\momo-wt\p19-derived2\work\agent-runs\20261027-autonomy-native-acceptance\revision-27b\operation-snapshot-note-two-reviews-failed.json |
| test-agent-video-duration-update.mjs | other | 1 | TypeError [ERR_INVALID_ARG_TYPE]: The "paths[0]" argument must be of type string. Received an instance of URL |

## 预期失败登记建议

不修改登记文件；以下12项在原家族实际退出0，建议主仓按同一源码及夹具核对后清除对应预期失败：

- test-agent-goal-context-continuation.mjs：本轮实际退出0；原登记原因：W17 定向复核：缺历史 work/context-continuation/original-overflow.json；需主仓补夹具，未改断言
- test-agent-read-output-preflight.mjs：本轮实际退出0；原登记原因：W17 定向复核：缺历史 work/read-output-preflight/original-run.json；恢复只读输入路径后仍缺夹具
- test-agent-content-persistence.mjs：本轮实际退出0；原登记原因：W17 定向复核：字段保护合同拒绝测试中的普通返工；产品/测试契约待主仓确认，保留原断言
- test-agent-conversation-ui.mjs：本轮实际退出0；原登记原因：产品契约待定：7/8 通过，所余一项断言与当前助手面板不一致（基线即失败）
- test-agent-creative-scope.mjs：本轮实际退出0；原登记原因：产品契约待定：要求目标源节点逐字保留用户约束，当前实现会拼接规划内容（基线即失败）
- test-agent-goal-asset-handle-observation.mjs：本轮实际退出0；原登记原因：产品契约待定：断言要求提示词写“先 assets.search”，现行提示词已改写为由 Host 刷新（基线即失败）
- test-agent-goal-catalog-scope.mjs：本轮实际退出0；原登记原因：产品契约待定：目录元数据断言与当前总控 schema 不一致（基线即失败）
- test-agent-goal-production-loop.mjs：本轮实际退出0；原登记原因：旧 coverage 夹具：complete 分支仍发旧格式，被“不能降级为旧 coverage”拒绝（基线即失败）
- test-agent-nested-group-inputs.mjs：本轮实际退出0；原登记原因：产品契约待定：内部图层组的拒绝条件与当前实现不一致（3/4 通过，基线即失败）
- test-agent-script-review-priority.mjs：本轮实际退出0；原登记原因：产品契约待定：剧本审阅提示词原文断言与当前版本不一致（基线即失败）
- test-agent-goal-model-context.mjs：本轮实际退出0；原登记原因：缺历史夹具 work/model-context/original-context.json
- test-agent-task-disposition.mjs：本轮实际退出0；原登记原因：缺历史夹具 work/authorization.json
