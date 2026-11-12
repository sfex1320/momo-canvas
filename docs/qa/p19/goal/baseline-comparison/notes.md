# Agent family 最终失败的基线对照

当前最终 family 共 254 项，180 passed / 73 failed / 1 expected-failure，summary.updatedAt 为 2026-11-10T02:13:56.335Z。本任务已在结束前重新读取该 summary，73 个 failed 全部入表；没有待补的新失败名单。

70 个非超时失败已在 948e1d76 的受限源码快照复现为相同失败：67 个相同缺失输入、1 个 URL-helper 掩盖的缺文件错误、1 个缺脱敏目录快照断言、1 个与当前 checkout 换行一致的规范 SHA 失败。它们不是本轮新增的行为失败。另 3 个超时由主端按原 300 秒门隔离复验，本对照没有重跑或提高超时。

| 分类 | 数量 | 对照结果 |
| --- | ---: | --- |
| 历史 work 夹具缺失 | 67 | current 与 baseline 都 code 1，归一化后的缺失相对路径逐项相同 |
| URL 夹具 helper 报错 | 1 | video-duration-update 两端都 code 1 / ERR_INVALID_ARG_TYPE；同一个 URL 指向缺失的 work/agent-runs/20261018-v2-open-source/video-duration-fixture.mjs |
| 缺脱敏目录快照 | 1 | reused-asset-delivery 两端都 code 1，原断言与两个候选输入位置相同；之前的本地资产复用检查已通过 |
| 规范文件 EOL 环境 | 1 | dev-checkpoint：Git raw LF 首跑 code 0，按当前 CRLF 恢复后 code 1，复现同 SHA 断言 |
| 原门限超时待主端复验 | 3 | group-reference-turn-guard、ordered-image-text-group、user-image-replacement；current 驱动 code 124、processExitCode 0 |

规范 SHA 双对照：基线原 blob 为 40f4bf6aa8e57132f486a0f8d9f9fbc8451b1de0d35b11bce680be23a7753832；当前工作树为 51100b0c5e031de9e149d23a3d0e184b1b250fd0c36778d2587ce4499bf6cdbb。当前文档 LF 归一化后与基线 blob 完全一致，git diff 948e1d76 -- docs/agent/OPEN_SOURCE_MASTER_V2.md 为空，core.autocrlf=true。第二次只调整快照内这一文档到当前 CRLF，未改原文档、脚本或断言。两个运行结果及 hash 都保留在 results.json / eol-comparison 缓存。

快照由 git archive 只导出已跟踪的 src、scripts、package/lock、tsconfig、vite 配置等，并按首次真实缺依赖补入同一提交的 skills、integrations 及规范文档。没有读取其他项目源码或 AppData。已有 node_modules 只读复用；单项硬编码 pnpm 路径通过其既有 AGENT_MAIN_ROOT 配置仅解析父目录依赖，并把待读历史夹具显式固定在快照路径，因此没有执行当前产品代码。H3 用既有环境变量绑定同一工作区的只读 native 输入副本，不复制、不补造缺失历史 work 夹具。

共实际运行 81 次（70 首跑、10 次补齐受限快照必要资源后的定向复跑、1 次 EOL 对照）。大日志留在 work/build-cache/p19-goal/baseline-comparison/logs。Node 预加载离线守卫阻止网络连接或监听，81 次运行的守卫触发均为 0；没有模型、收费、真实服务或 GUI 操作。测试自建的 Git 隔离 fixture 仅位于指定 G 盘证据目录，主项目 Git HEAD/索引没有写入。本轮未修改产品源码、测试、依赖或预期失败登记。

结果 JSON 为逐项证据；SAME_* 表示两端均已验证失败原因，不表示测试通过。TIMEOUT 待验项没有伪装成基线已通过。缓存未做递归删除。

| 失败脚本 | current → baseline | 分类 | 缺失相对路径/原因 |
| --- | --- | --- | --- |
| test-agent-append-landing-consistency.mjs | 1 → 1 | SAME_MISSING_INPUT | work/agent-runs/20261103-codex-runtime/fixtures/codex-run-unlanded-append.json |
| test-agent-append-landing-ready-entry.mjs | 1 → 1 | SAME_MISSING_INPUT | work/agent-runs/20261103-codex-runtime/fixtures/codex-run-unlanded-append.json |
| test-agent-arrange-precondition.mjs | 1 → 1 | SAME_MISSING_INPUT | work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run6-arrange.json |
| test-agent-asset-handle-recovery.mjs | 1 → 1 | SAME_MISSING_INPUT | work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-disposition-tools-first.json |
| test-agent-bible-current-source-contract.mjs | 1 → 1 | SAME_MISSING_INPUT | work/agent-runs/20261026-scene-authorized-continuation/native/actual-completed.json |
| test-agent-comfy-policy-confirm.mjs | 1 → 1 | SAME_MISSING_INPUT | work/agent-runs/20261025-h3-canonical-repair/native/failure-state.json |
| test-agent-content-contracts.mjs | 1 → 1 | SAME_MISSING_INPUT | work/agent-runs/20261017-ollama-recovery/goal-original-selected-image.txt |
| test-agent-conversation-adopt-current.mjs | 1 → 1 | SAME_MISSING_INPUT | work/agent-runs/20261018-v2-open-source/transitive-output-worker/test-transitive-output.mjs |
| test-agent-conversation-media-recovery.mjs | 1 → 1 | SAME_MISSING_INPUT | work/agent-runs/20261018-v2-open-source/video-duration-fixture.mjs |
| test-agent-conversation-review-resume.mjs | 1 → 1 | SAME_MISSING_INPUT | work/agent-runs/20261017-t16-unattended/round-2/second-storyboard-rejection-before.json |
| test-agent-design-delivery-lifecycle.mjs | 1 → 1 | SAME_MISSING_INPUT | work/agent-runs/20261025-design-conversation/variant-native-resumed/normal-reopen-state.json |
| test-agent-design-variant-rework.mjs | 1 → 1 | SAME_MISSING_INPUT | work/agent-runs/20261025-design-conversation/native-scope-fixed/actual-result.json |
| test-agent-dev-checkpoint.mjs | 1 → 1 | SAME_CHECKOUT_EOL_BASELINE_FAILURE | 规范 LF/CRLF 的 SHA 差异 |
| test-agent-execution-local-scope.mjs | 1 → 1 | SAME_MISSING_INPUT | work/agent-runs/20261025-h3-canonical-repair/native-policy-ledger/failure-state.json |
| test-agent-explanation-contract.mjs | 1 → 1 | SAME_MISSING_INPUT | work/agent-runs/20261027-autonomy-native-acceptance/isolated-content-explanation/work/revision27b-fixture.json |
| test-agent-explanation-review-schema-integration.mjs | 1 → 1 | SAME_MISSING_INPUT | work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-note-v13-structured-review-settled.json |
| test-agent-explanation-review-schema.mjs | 1 → 1 | SAME_MISSING_INPUT | work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-note-v13-structured-review-settled.json |
| test-agent-explanation-review-scope.mjs | 1 → 1 | SAME_MISSING_INPUT | work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-note-v12-review-false.json |
| test-agent-feed-known-preflight.mjs | 1 → 1 | SAME_MISSING_INPUT | work/agent-runs/20261027-autonomy-native-acceptance/run-boot8-before-continuation.json |
| test-agent-field-length-repair-source.mjs | 1 → 1 | SAME_MISSING_INPUT | work/agent-runs/20261026-ollama-recovery/scene-length-final/actual-completed.json |
| test-agent-field-length-schema.mjs | 1 → 1 | SAME_MISSING_INPUT | work/agent-runs/20261026-ollama-recovery/scene-length-final/actual-completed.json |
| test-agent-field-length.mjs | 1 → 1 | SAME_MISSING_INPUT | work/agent-runs/20261026-ollama-recovery/original-scene-resumed/actual-completed.json |
| test-agent-generic-text-body.mjs | 1 → 1 | SAME_MISSING_INPUT | work/agent-runs/20261028-backlog-completion/native/a1-progress-3.json |
| test-agent-goal-answer-scope.mjs | 1 → 1 | SAME_MISSING_INPUT | work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run3-after-answers.json |
| test-agent-goal-append-scope.mjs | 1 → 1 | SAME_MISSING_INPUT | work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/semantic-layout-native-source-before-tools.json |
| test-agent-goal-board-criteria.mjs | 1 → 1 | SAME_MISSING_INPUT | work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run5-board-criterion.json |
| test-agent-goal-complete-race.mjs | 1 → 1 | SAME_MISSING_INPUT | work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run8-complete-race.json |
| test-agent-goal-correction-segment.mjs | 1 → 1 | SAME_MISSING_INPUT | work/agent-runs/20261102-m1-resume/fixtures/m1-correction-limit-20261103.json |
| test-agent-goal-decision-abandon.mjs | 1 → 1 | SAME_MISSING_INPUT | work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run8-decision-cancel.json |
| test-agent-goal-delivery-finalization.mjs | 1 → 1 | SAME_MISSING_INPUT | work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-bounded-layout-native-stopped-final.json |
| test-agent-goal-evidence-facts.mjs | 1 → 1 | SAME_MISSING_INPUT | work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run5-final.json |
| test-agent-goal-known-decision-recovery.mjs | 1 → 1 | SAME_MISSING_INPUT | work/agent-runs/20261027-autonomy-native-acceptance/native-7-durable-run.json |
| test-agent-goal-layout-source-scope.mjs | 1 → 1 | SAME_MISSING_INPUT | work/agent-runs/20261027-autonomy-native-acceptance/run-boot8-rework-result.json |
| test-agent-goal-media-evidence.mjs | 1 → 1 | SAME_MISSING_INPUT | work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run5-evidence.json |
| test-agent-goal-observation-dispatch.mjs | 1 → 1 | SAME_MISSING_INPUT | work/agent-runs/20261102-m1-resume/fixtures/m1-arrange-unknown-20261103.json |
| test-agent-goal-preflight.mjs | 1 → 1 | SAME_MISSING_INPUT | work/agent-runs/20261027-autonomy-native-acceptance/preflight-scope.json |
| test-agent-goal-process-facts.mjs | 1 → 1 | SAME_MISSING_INPUT | work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run8-process.json |
| test-agent-goal-prompt-preservation.mjs | 1 → 1 | SAME_MISSING_INPUT | work/agent-runs/20261025-authorized-real-acceptance/p0/actual-result.json |
| test-agent-goal-quality-upstream.mjs | 1 → 1 | SAME_MISSING_INPUT | work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run4-unverified.json |
| test-agent-goal-read-receipt.mjs | 1 → 1 | SAME_MISSING_INPUT | work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run5-paused.json |
| test-agent-goal-review-facts.mjs | 1 → 1 | SAME_MISSING_INPUT | work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run7-review.json |
| test-agent-goal-review-scope.mjs | 1 → 1 | SAME_MISSING_INPUT | work/agent-runs/20261102-m1-resume/fixtures/m1-stopped-20261103.json |
| test-agent-goal-rework-eligibility.mjs | 1 → 1 | SAME_MISSING_INPUT | work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/run-bad-blocked-rework.json |
| test-agent-goal-text-row-role.mjs | 1 → 1 | SAME_MISSING_INPUT | work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run8-text-rows.json |
| test-agent-goal-tool-validate-preflight.mjs | 1 → 1 | SAME_MISSING_INPUT | work/agent-runs/20261102-m1-resume/fixtures/m1-arrange-unknown-20261103.json |
| test-agent-group-reference-turn-guard.mjs | 124 → 未执行 | AWAITING_MAIN_TIMEOUT_RECHECK | 主端原 300 秒门隔离复验 |
| test-agent-h3-full-rework.mjs | 1 → 1 | SAME_MISSING_INPUT | work/agent-runs/20261025-h3-canonical-repair/canonical-shot2.txt |
| test-agent-input-group-policy-continuity.mjs | 1 → 1 | SAME_MISSING_INPUT | work/agent-runs/20261019-assistant-convergence/parameter-group-chat-live-actual/returned.json |
| test-agent-layer-group.mjs | 1 → 1 | SAME_MISSING_INPUT | work/agent-runs/20261021-group-layer-members/ordinary-scope.json |
| test-agent-local-execution-scope.mjs | 1 → 1 | SAME_MISSING_INPUT | work/agent-runs/20261028-backlog-completion/m1/native/inspect-m1.mjs |
| test-agent-local-scope-models-signature.mjs | 1 → 1 | SAME_MISSING_INPUT | work/agent-runs/20261102-m1-resume/fixtures/m1-native-state.json |
| test-agent-manual-group-bindings.mjs | 1 → 1 | SAME_MISSING_INPUT | work/agent-runs/20261018-v2-open-source/group-cascade-worker/test-group-cascade.mjs |
| test-agent-manual-preserved-output.mjs | 1 → 1 | SAME_MISSING_INPUT | work/agent-runs/20261025-gallery-pair-native/tail-recovery/initial-read.json |
| test-agent-ordered-image-text-group.mjs | 124 → 未执行 | AWAITING_MAIN_TIMEOUT_RECHECK | 主端原 300 秒门隔离复验 |
| test-agent-output-revalidation.mjs | 1 → 1 | SAME_MISSING_INPUT | work/agent-runs/20261025-comfy-candidates-native/initial-read.json |
| test-agent-output-source-identity.mjs | 1 → 1 | SAME_MISSING_INPUT | work/agent-runs/20261026-unbounded-p0p1/comfy-mixed-native/native-recovery-finish/real-mixed-result.json |
| test-agent-programmatic-delivery-evidence.mjs | 1 → 1 | SAME_MISSING_INPUT | work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-bounded-layout-native-stopped-final.json |
| test-agent-replacement-source-paths.mjs | 1 → 1 | SAME_MISSING_INPUT | work/agent-runs/20261026-unbounded-p0p1/kimi-output-identity/review-fixtures/26_bput-e2.png |
| test-agent-reused-asset-delivery.mjs | 1 → 1 | SAME_MISSING_CONTEXT_SNAPSHOT | ../supervisor-context-fixture.json ; work/agent-runs/20261027-autonomy-native-acceptance/supervisor-context-fixture.json |
| test-agent-run-feed-delivery-view.mjs | 1 → 1 | SAME_MISSING_INPUT | work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-bounded-layout-native-stopped-final.json |
| test-agent-script-default-review-resume.mjs | 1 → 1 | SAME_MISSING_INPUT | work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/run-default-review-false-failure.json |
| test-agent-script-narrative-review.mjs | 1 → 1 | SAME_MISSING_INPUT | work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/run-native-script-recheck-rejected.json |
| test-agent-semantic-canvas-sections.mjs | 1 → 1 | SAME_MISSING_INPUT | work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-note-v13-structured-review-settled.json |
| test-agent-semantic-work-sections.mjs | 1 → 1 | SAME_MISSING_INPUT | work/agent-runs/20261102-m1-resume/fixtures/m1-native-state.json |
| test-agent-text-count-scope.mjs | 1 → 1 | SAME_MISSING_INPUT | work/agent-runs/20261017-ollama-recovery/goal-original-selected-image.txt |
| test-agent-text-feedback-scope.mjs | 1 → 1 | SAME_MISSING_INPUT | work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-note-v13-structured-review-settled.json |
| test-agent-text-field-repair.mjs | 1 → 1 | SAME_MISSING_INPUT | work/agent-runs/20261017-t16-unattended/round-2/second-storyboard-rejection-before.json |
| test-agent-text-length-source-scope.mjs | 1 → 1 | SAME_MISSING_INPUT | work/agent-runs/20261027-autonomy-native-acceptance/run-boot8-rework-result.json |
| test-agent-text-no-output-checkpoint.mjs | 1 → 1 | SAME_MISSING_INPUT | work/agent-runs/20261026-ollama-recovery/original-scene/failure-state.json |
| test-agent-text-only-task-scope.mjs | 1 → 1 | SAME_MISSING_INPUT | work/agent-runs/20261017-ollama-recovery/goal-original-selected-image.txt |
| test-agent-text-review-upstream.mjs | 1 → 1 | SAME_MISSING_INPUT | work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-note-two-reviews-failed.json |
| test-agent-user-image-replacement.mjs | 124 → 未执行 | AWAITING_MAIN_TIMEOUT_RECHECK | 主端原 300 秒门隔离复验 |
| test-agent-video-duration-update.mjs | 1 → 1 | SAME_URL_HELPER_MASKS_MISSING_INPUT | work/agent-runs/20261018-v2-open-source/video-duration-fixture.mjs |

## 主端最终补充

三个超时项在其它重型检查结束后，按原300000毫秒门槛逐项运行（jobs=1）：group-reference-turn-guard 73439ms、ordered-image-text-group 66773ms、user-image-replacement 30942ms，退出码均0，未调高时限。原冷跑超时仍保留为失败证据；最终对照70个同基线失败、3个原限额复验通过、新增未解决失败0。详见上级 timeout-summary.json 与 summary.json。
