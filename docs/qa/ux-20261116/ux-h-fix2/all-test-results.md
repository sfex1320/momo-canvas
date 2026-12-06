# 扩展检索回归逐项退出码

150 个匹配入口均已记账：121 个实际测试入口退出 0，26 个因历史夹具、原生依赖或旧测试宿主等限制退出 1；另有 1 个已声明 time-map 基线失败退出 1（不计本轮回归失败），2 个旧聚合入口只输出清单、退出 0，未当作测试通过。

指定导演台/ux-h 验收、类型、覆盖与生产包门禁全部退出 0；详见 [required-results.json](required-results.json)。

canvas-subscription-regressions 的 92 个子项：84 PASS、5 FAIL、3 原有原生快照守卫 NOT_RUN。两项子测试缺 @xyflow/react 替身导出，三项缺历史资料。未修改这些无关测试或生产代码，见 [子项记录](inventory/aggregate-child-failures.json)。

initial-manual-video 仅将原 ComfyUI 内 FFmpeg 执行路径映射到独立 FFmpeg，合成媒体的 43 项技术检查退出 0；没有启动 ComfyUI。画布聚合仅将两处输出路径映射到本任务目录，未改断言。原始/改写哈希与路径记录保留在 regression-rest/canvas-aggregate/path-rewrites.jsonl。

源文件哈希、环境、命令、退出码、原始日志均保留。除 time-map 外，不把尚未实跑对照的限制称作已证明的基线失败。

## 非零退出与执行限制

| 脚本 | 退出码 | 原因 | 日志 |
| --- | ---: | --- | --- |
| test-agent-append-landing-ready-entry.mjs | 1 | 缺少历史夹具；Error: 缺少夹具：G:\Project\momo-wt\ux-int2\work\agent-runs\20261103-codex-runtime\fixtures\codex-run-unlanded-append.json | [日志](regression-rest/leaf/cache/test-agent-append-landing-ready-entry/ux-h-fix2-leaf.log) |
| test-agent-asset-handle-recovery.mjs | 1 | 缺少历史夹具；Error: 缺少夹具：G:\Project\momo-wt\ux-int2\work\agent-runs\20261027-autonomy-native-acceptance\revision-27b\operation-snapshot-disposition-tools-first.json | [日志](regression-rest/leaf/cache/test-agent-asset-handle-recovery/ux-h-fix2-leaf.log) |
| test-agent-comfy-policy-confirm.mjs | 1 | 缺少历史夹具；Error: 缺少夹具：G:\Project\momo-wt\ux-int2\work\agent-runs\20261025-h3-canonical-repair\native\failure-state.json | [日志](regression-rest/serial/cache/test-agent-comfy-policy-confirm/ux-h-fix2-serial.log) |
| test-agent-conversation-media-recovery.mjs | 1 | 缺少历史夹具；Error: 缺少夹具：G:\Project\momo-wt\ux-int2\work\agent-runs\20261018-v2-open-source\video-duration-fixture.mjs | [日志](regression-rest/serial/cache/test-agent-conversation-media-recovery/ux-h-fix2-serial.log) |
| test-agent-execution-local-scope.mjs | 1 | 缺少历史夹具；Error: 缺少夹具：G:\Project\momo-wt\ux-int2\work\agent-runs\20261025-h3-canonical-repair\native-policy-ledger\failure-state.json | [日志](regression-rest/serial/cache/test-agent-execution-local-scope/ux-h-fix2-serial.log) |
| test-agent-explanation-contract.mjs | 1 | 缺少历史夹具；Error: 缺少夹具：G:\Project\momo-wt\ux-int2\work\agent-runs\20261027-autonomy-native-acceptance\isolated-content-explanation\work\revision27b-fixture.json | [日志](regression-rest/leaf/cache/test-agent-explanation-contract/ux-h-fix2-leaf.log) |
| test-agent-goal-append-scope.mjs | 1 | 缺少历史夹具；Error: ENOENT: no such file or directory, open 'G:\Project\momo-wt\ux-int2\work\agent-runs\20261027-autonomy-native-acceptance\revision-27b\semantic-layout-native-source-before-tools.json' | [日志](regression-rest/leaf/cache/test-agent-goal-append-scope/ux-h-fix2-leaf.log) |
| test-agent-h3-full-rework.mjs | 1 | 缺少历史夹具；Error: ENOENT: no such file or directory, open 'G:\Project\momo-wt\ux-int2\work\build-cache\agent-native-fixtures\agent-runtime.json' | [日志](regression-rest/serial/cache/test-agent-h3-full-rework/ux-h-fix2-serial.log) |
| test-agent-media-parameters.mjs | 1 | 缺少历史夹具；Error: 缺少真实故事插图记录：G:\Project\momo-wt\ux-int2\work\build-cache\stk-fixtures\multistep-story-run.json | [日志](regression-rest/leaf/cache/test-agent-media-parameters/ux-h-fix2-leaf.log) |
| test-agent-output-source-identity.mjs | 1 | 缺少历史夹具；Error: 缺少夹具：G:\Project\momo-wt\ux-int2\work\agent-runs\20261026-unbounded-p0p1\comfy-mixed-native\native-recovery-finish\real-mixed-result.json | [日志](regression-rest/leaf/cache/test-agent-output-source-identity/ux-h-fix2-leaf.log) |
| test-agent-programmatic-delivery-evidence.mjs | 1 | 缺少历史夹具；Error: 缺少夹具：G:\Project\momo-wt\ux-int2\work\agent-runs\20261027-autonomy-native-acceptance\revision-27b\operation-snapshot-bounded-layout-native-stopped-final.json | [日志](regression-rest/leaf/cache/test-agent-programmatic-delivery-evidence/ux-h-fix2-leaf.log) |
| test-agent-prompt-context-replay.mjs | 1 | 缺少历史夹具；Error: ENOENT: no such file or directory, open 'G:\Project\momo-wt\ux-int2\work\build-cache\stk-fixtures\dog-sticker-run.json' | [日志](regression-rest/leaf/cache/test-agent-prompt-context-replay/ux-h-fix2-leaf.log) |
| test-agent-prompt-hygiene.mjs | 1 | 缺少历史夹具；Error: 缺少真实狗狗表情包夹具：G:\Project\momo-wt\ux-int2\work\build-cache\stk-fixtures\dog-sticker-run.json | [日志](regression-rest/leaf/cache/test-agent-prompt-hygiene/ux-h-fix2-leaf.log) |
| test-agent-script-default-review-resume.mjs | 1 | 缺少历史夹具；Error: 缺少夹具：G:\Project\momo-wt\ux-int2\work\agent-runs\20261027-autonomy-native-acceptance\revision-27b\run-default-review-false-failure.json | [日志](regression-rest/leaf/cache/test-agent-script-default-review-resume/ux-h-fix2-leaf.log) |
| test-agent-script-narrative-review.mjs | 1 | 缺少历史夹具；Error: 缺少夹具：G:\Project\momo-wt\ux-int2\work\agent-runs\20261027-autonomy-native-acceptance\revision-27b\run-native-script-recheck-rejected.json | [日志](regression-rest/leaf/cache/test-agent-script-narrative-review/ux-h-fix2-leaf.log) |
| test-agent-semantic-canvas-sections.mjs | 1 | 缺少历史夹具；Error: 缺少夹具：G:\Project\momo-wt\ux-int2\work\agent-runs\20261027-autonomy-native-acceptance\revision-27b\operation-snapshot-note-v13-structured-review-settled.json | [日志](regression-rest/leaf/cache/test-agent-semantic-canvas-sections/ux-h-fix2-leaf.log) |
| test-agent-semantic-work-sections.mjs | 1 | 缺少历史夹具；Error: 缺少夹具：G:\Project\momo-wt\ux-int2\work\agent-runs\20261102-m1-resume\fixtures\m1-native-state.json | [日志](regression-rest/leaf/cache/test-agent-semantic-work-sections/ux-h-fix2-leaf.log) |
| test-agent-video-duration-update.mjs | 1 | 缺少夹具，旧加载器 URL 诊断错误；TypeError [ERR_INVALID_ARG_TYPE]: The "paths[0]" argument must be of type string. Received an instance of URL | [日志](regression-rest/leaf/cache/test-agent-video-duration-update/ux-h-fix2-leaf.log) |
| test-canvas-drag-perf-runtime.mjs | 1 | 旧宿主构造任务缺少 data；TypeError: Cannot read properties of undefined (reading 'prompt') | [日志](regression-rest/serial/cache/test-canvas-drag-perf-runtime/ux-h-fix2-serial.log) |
| test-canvas-subscription-regressions.mjs | 1 | 聚合子测试旧替身/历史夹具限制； | [日志](regression-rest/canvas-aggregate/cache/test-canvas-subscription-regressions/ux-h-fix2-canvas-aggregate.log) |
| test-director-audio-title-render.mjs | 1 | 缺少本工作区 Rust 预编译依赖；Error: ENOENT: no such file or directory, scandir 'G:\Project\momo-wt\ux-int2\src-tauri\target\debug\deps' | [日志](regression-rest/serial/cache/test-director-audio-title-render/ux-h-fix2-serial.log) |
| test-director-time-map.mjs | 1 | 已知 time-map 基线，不计本轮失败；Error: Build failed with 74 errors: | [日志](regression-rest/leaf/cache/test-director-time-map/ux-h-fix2-leaf.log) |
| test-parts-p11-regression.mjs | 0 | inventory-only-real-env-excluded； | [日志](regression-rest/legacy-inventory/test-parts-p11-regression/stdout.log) |
| test-parts-perf-real-runtime.mjs | 1 | 缺少夹具导致 HTTP/JSON/等待失败；缺少work/build-cache/parts-fixtures/real-20261106/board.fixture.json；HTTP返回ENOENT文字，浏览器JSON解析失败后等待120秒超时。 | [日志](regression-rest/serial/cache/test-parts-perf-real-runtime/ux-h-fix2-serial.log) |
| test-parts-text-repair-integration.mjs | 1 | 缺少历史夹具；Error: ENOENT: no such file or directory, open 'G:\Project\momo-wt\ux-int2\work\build-cache\p16-fixtures\sofa-src.png' | [日志](regression-rest/leaf/cache/test-parts-text-repair-integration/ux-h-fix2-leaf.log) |
| test-parts-undo-steps-runtime.mjs | 1 | 缺少历史夹具；Error: ENOENT: no such file or directory, open 'G:\Project\momo-wt\ux-int2\work\build-cache\parts-fixtures\real-20261106\job.fixture.json' | [日志](regression-rest/leaf/cache/test-parts-undo-steps-runtime/ux-h-fix2-leaf.log) |
| test-parts-w5-regression.mjs | 0 | inventory-only-real-env-excluded； | [日志](regression-rest/legacy-inventory/test-parts-w5-regression/stdout.log) |
| test-psd-sticker-group.mjs | 1 | 缺少历史夹具；Error: 合成用例已通过；历史表情包回归缺少 work/build-cache/stk-fixtures/corgi-group-nodes.json，请在主仓补跑，不得伪造该记录 | [日志](regression-rest/serial/cache/test-psd-sticker-group/ux-h-fix2-serial.log) |
| test-vector-parts-vision.mjs | 1 | 缺少历史夹具；Error: ENOENT: no such file or directory, open 'G:\Project\momo-wt\ux-int2\work\build-cache\parts-fixtures\autumn-poster-screenshot.png' | [日志](regression-rest/leaf/cache/test-vector-parts-vision/ux-h-fix2-leaf.log) |

## 全部 150 个匹配入口

| 脚本 | 退出码 | 状态 | 日志 |
| --- | ---: | --- | --- |
| test-agent-append-landing-ready-entry.mjs | 1 | 失败/限制 | [日志](regression-rest/leaf/cache/test-agent-append-landing-ready-entry/ux-h-fix2-leaf.log) |
| test-agent-asset-handle-recovery.mjs | 1 | 失败/限制 | [日志](regression-rest/leaf/cache/test-agent-asset-handle-recovery/ux-h-fix2-leaf.log) |
| test-agent-canvas-layout.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-agent-canvas-layout/ux-h-fix2-leaf.log) |
| test-agent-capability-prompt-demand.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-agent-capability-prompt-demand/ux-h-fix2-leaf.log) |
| test-agent-comfy-parameters.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-agent-comfy-parameters/ux-h-fix2-leaf.log) |
| test-agent-comfy-policy-confirm.mjs | 1 | 失败/限制 | [日志](regression-rest/serial/cache/test-agent-comfy-policy-confirm/ux-h-fix2-serial.log) |
| test-agent-comfy-recovery.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-agent-comfy-recovery/ux-h-fix2-leaf.log) |
| test-agent-content-persistence.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-agent-content-persistence/ux-h-fix2-leaf.log) |
| test-agent-conversation-asset-input.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-agent-conversation-asset-input/ux-h-fix2-leaf.log) |
| test-agent-conversation-film-post.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-agent-conversation-film-post/ux-h-fix2-leaf.log) |
| test-agent-conversation-media-recovery.mjs | 1 | 失败/限制 | [日志](regression-rest/serial/cache/test-agent-conversation-media-recovery/ux-h-fix2-serial.log) |
| test-agent-conversation-media-tools.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-agent-conversation-media-tools/ux-h-fix2-leaf.log) |
| test-agent-creative-scope.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-agent-creative-scope/ux-h-fix2-leaf.log) |
| test-agent-ctx-capabilities.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-agent-ctx-capabilities/ux-h-fix2-leaf.log) |
| test-agent-ctx-replay.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-agent-ctx-replay/ux-h-fix2-leaf.log) |
| test-agent-derived-evidence.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-agent-derived-evidence/ux-h-fix2-leaf.log) |
| test-agent-derived-local-chain-video.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-agent-derived-local-chain-video/ux-h-fix2-leaf.log) |
| test-agent-derived-video.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-agent-derived-video/ux-h-fix2-leaf.log) |
| test-agent-director-bridge.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-agent-director-bridge/ux-h-fix2-leaf.log) |
| test-agent-director-review-quality.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-agent-director-review-quality/ux-h-fix2-leaf.log) |
| test-agent-execution-local-scope.mjs | 1 | 失败/限制 | [日志](regression-rest/serial/cache/test-agent-execution-local-scope/ux-h-fix2-serial.log) |
| test-agent-explanation-contract.mjs | 1 | 失败/限制 | [日志](regression-rest/leaf/cache/test-agent-explanation-contract/ux-h-fix2-leaf.log) |
| test-agent-film-post-audio-confirmation.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-agent-film-post-audio-confirmation/ux-h-fix2-leaf.log) |
| test-agent-goal-append-scope.mjs | 1 | 失败/限制 | [日志](regression-rest/leaf/cache/test-agent-goal-append-scope/ux-h-fix2-leaf.log) |
| test-agent-goal-context-budget.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-agent-goal-context-budget/ux-h-fix2-leaf.log) |
| test-agent-group-reference-replacement.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-agent-group-reference-replacement/ux-h-fix2-leaf.log) |
| test-agent-h3-full-rework.mjs | 1 | 失败/限制 | [日志](regression-rest/serial/cache/test-agent-h3-full-rework/ux-h-fix2-serial.log) |
| test-agent-image-output-options.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-agent-image-output-options/ux-h-fix2-leaf.log) |
| test-agent-image-size-update.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-agent-image-size-update/ux-h-fix2-leaf.log) |
| test-agent-initial-manual-video.mjs | 0 | 通过 | [日志](regression-rest/serial/cache/test-agent-initial-manual-video/ux-h-fix2-serial.log) |
| test-agent-long-records.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-agent-long-records/ux-h-fix2-leaf.log) |
| test-agent-media-parameters.mjs | 1 | 失败/限制 | [日志](regression-rest/leaf/cache/test-agent-media-parameters/ux-h-fix2-leaf.log) |
| test-agent-media-text.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-agent-media-text/ux-h-fix2-leaf.log) |
| test-agent-middle-input-director.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-agent-middle-input-director/ux-h-fix2-leaf.log) |
| test-agent-output-isolation-host.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-agent-output-isolation-host/ux-h-fix2-leaf.log) |
| test-agent-output-isolation.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-agent-output-isolation/ux-h-fix2-leaf.log) |
| test-agent-output-recovery-controller.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-agent-output-recovery-controller/ux-h-fix2-leaf.log) |
| test-agent-output-source-identity.mjs | 1 | 失败/限制 | [日志](regression-rest/leaf/cache/test-agent-output-source-identity/ux-h-fix2-leaf.log) |
| test-agent-p19-layout.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-agent-p19-layout/ux-h-fix2-leaf.log) |
| test-agent-planreq-capability-negation.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-agent-planreq-capability-negation/ux-h-fix2-leaf.log) |
| test-agent-produced-group-video-frames.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-agent-produced-group-video-frames/ux-h-fix2-leaf.log) |
| test-agent-programmatic-delivery-evidence.mjs | 1 | 失败/限制 | [日志](regression-rest/leaf/cache/test-agent-programmatic-delivery-evidence/ux-h-fix2-leaf.log) |
| test-agent-project-checkpoint.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-agent-project-checkpoint/ux-h-fix2-leaf.log) |
| test-agent-prompt-context-replay.mjs | 1 | 失败/限制 | [日志](regression-rest/leaf/cache/test-agent-prompt-context-replay/ux-h-fix2-leaf.log) |
| test-agent-prompt-hygiene.mjs | 1 | 失败/限制 | [日志](regression-rest/leaf/cache/test-agent-prompt-hygiene/ux-h-fix2-leaf.log) |
| test-agent-rework-cas.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-agent-rework-cas/ux-h-fix2-leaf.log) |
| test-agent-rework-scope-preservation.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-agent-rework-scope-preservation/ux-h-fix2-leaf.log) |
| test-agent-rework.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-agent-rework/ux-h-fix2-leaf.log) |
| test-agent-routing.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-agent-routing/ux-h-fix2-leaf.log) |
| test-agent-runtime-conversation-guards.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-agent-runtime-conversation-guards/ux-h-fix2-leaf.log) |
| test-agent-script-default-review-resume.mjs | 1 | 失败/限制 | [日志](regression-rest/leaf/cache/test-agent-script-default-review-resume/ux-h-fix2-leaf.log) |
| test-agent-script-narrative-review.mjs | 1 | 失败/限制 | [日志](regression-rest/leaf/cache/test-agent-script-narrative-review/ux-h-fix2-leaf.log) |
| test-agent-seed-update.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-agent-seed-update/ux-h-fix2-leaf.log) |
| test-agent-semantic-canvas-sections.mjs | 1 | 失败/限制 | [日志](regression-rest/leaf/cache/test-agent-semantic-canvas-sections/ux-h-fix2-leaf.log) |
| test-agent-semantic-work-sections.mjs | 1 | 失败/限制 | [日志](regression-rest/leaf/cache/test-agent-semantic-work-sections/ux-h-fix2-leaf.log) |
| test-agent-skill-contracts.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-agent-skill-contracts/ux-h-fix2-leaf.log) |
| test-agent-static-registration-durable.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-agent-static-registration-durable/ux-h-fix2-leaf.log) |
| test-agent-static-sound-quality.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-agent-static-sound-quality/ux-h-fix2-leaf.log) |
| test-agent-video-duration-update.mjs | 1 | 失败/限制 | [日志](regression-rest/leaf/cache/test-agent-video-duration-update/ux-h-fix2-leaf.log) |
| test-agent-video-frame-batch-input.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-agent-video-frame-batch-input/ux-h-fix2-leaf.log) |
| test-agent-workbench-tools.mjs | 0 | 通过 | [日志](regression-rest/serial/cache/test-agent-workbench-tools/ux-h-fix2-serial.log) |
| test-b3-ui.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-b3-ui/ux-h-fix2-leaf.log) |
| test-background-run.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-background-run/ux-h-fix2-leaf.log) |
| test-background-stage.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-background-stage/ux-h-fix2-leaf.log) |
| test-board-agent-cold-storage-integration.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-board-agent-cold-storage-integration/ux-h-fix2-leaf.log) |
| test-board-selectors.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-board-selectors/ux-h-fix2-leaf.log) |
| test-canvas-drag-perf-runtime.mjs | 1 | 失败/限制 | [日志](regression-rest/serial/cache/test-canvas-drag-perf-runtime/ux-h-fix2-serial.log) |
| test-canvas-subscription-regressions.mjs | 1 | 失败/限制 | [日志](regression-rest/canvas-aggregate/cache/test-canvas-subscription-regressions/ux-h-fix2-canvas-aggregate.log) |
| test-canvas-wire-apply.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-canvas-wire-apply/ux-h-fix2-leaf.log) |
| test-capability-meta.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-capability-meta/ux-h-fix2-leaf.log) |
| test-codex-credits-precheck.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-codex-credits-precheck/ux-h-fix2-leaf.log) |
| test-codex-recovery-adoption.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-codex-recovery-adoption/ux-h-fix2-leaf.log) |
| test-comfy-catalog-sync.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-comfy-catalog-sync/ux-h-fix2-leaf.log) |
| test-comfy-execution.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-comfy-execution/ux-h-fix2-leaf.log) |
| test-comfy-output-recovery.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-comfy-output-recovery/ux-h-fix2-leaf.log) |
| test-comfy-video-recovery.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-comfy-video-recovery/ux-h-fix2-leaf.log) |
| test-director-apimart-frame-lifecycle.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-director-apimart-frame-lifecycle/ux-h-fix2-leaf.log) |
| test-director-audio-title-render.mjs | 1 | 失败/限制 | [日志](regression-rest/serial/cache/test-director-audio-title-render/ux-h-fix2-serial.log) |
| test-director-budget-freeze.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-director-budget-freeze/ux-h-fix2-leaf.log) |
| test-director-capability-project-scope.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-director-capability-project-scope/ux-h-fix2-leaf.log) |
| test-director-delivery.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-director-delivery/ux-h-fix2-leaf.log) |
| test-director-p1-timeline.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-director-p1-timeline/ux-h-fix2-leaf.log) |
| test-director-persistence.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-director-persistence/ux-h-fix2-leaf.log) |
| test-director-prompt-persistence.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-director-prompt-persistence/ux-h-fix2-leaf.log) |
| test-director-prompt-review.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-director-prompt-review/ux-h-fix2-leaf.log) |
| test-director-queue-recovery.mjs | 0 | 通过 | [日志](required/test-director-queue-recovery/test.log) |
| test-director-reference-capacity.mjs | 0 | 通过 | [日志](required/test-director-reference-capacity/test.log) |
| test-director-reference-memory.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-director-reference-memory/ux-h-fix2-leaf.log) |
| test-director-stale-output.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-director-stale-output/ux-h-fix2-leaf.log) |
| test-director-time-map.mjs | 1 | 已知基线 | [日志](regression-rest/leaf/cache/test-director-time-map/ux-h-fix2-leaf.log) |
| test-director-visual-context.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-director-visual-context/ux-h-fix2-leaf.log) |
| test-director-visual-review.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-director-visual-review/ux-h-fix2-leaf.log) |
| test-editing-audio-source-metadata.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-editing-audio-source-metadata/ux-h-fix2-leaf.log) |
| test-editing-export-title-gate.mjs | 0 | 通过 | [日志](regression-rest/serial/cache/test-editing-export-title-gate/ux-h-fix2-serial.log) |
| test-enhance-engines.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-enhance-engines/ux-h-fix2-leaf.log) |
| test-enhance-hybrid-runtime.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-enhance-hybrid-runtime/ux-h-fix2-leaf.log) |
| test-enhance-model.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-enhance-model/ux-h-fix2-leaf.log) |
| test-enhance-visibility.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-enhance-visibility/ux-h-fix2-leaf.log) |
| test-hotkeys.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-hotkeys/ux-h-fix2-leaf.log) |
| test-integ-cache-persist.mjs | 0 | 通过 | [日志](regression-rest/serial/cache/test-integ-cache-persist/ux-h-fix2-serial.log) |
| test-integ-cache-storage.mjs | 0 | 通过 | [日志](regression-rest/serial/cache/test-integ-cache-storage/ux-h-fix2-serial.log) |
| test-integ-compiled-access.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-integ-compiled-access/ux-h-fix2-leaf.log) |
| test-integ-deps-coverage.mjs | 0 | 通过 | [日志](regression-rest/serial/cache/test-integ-deps-coverage/ux-h-fix2-serial.log) |
| test-local-mcp-processing.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-local-mcp-processing/ux-h-fix2-leaf.log) |
| test-local-mcp.mjs | 0 | 通过 | [日志](regression-rest/serial/cache/test-local-mcp/ux-h-fix2-serial.log) |
| test-mock-provider.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-mock-provider/ux-h-fix2-leaf.log) |
| test-multi-select-core.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-multi-select-core/ux-h-fix2-leaf.log) |
| test-no-native-select.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-no-native-select/ux-h-fix2-leaf.log) |
| test-node-controls.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-node-controls/ux-h-fix2-leaf.log) |
| test-node-image-writeback.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-node-image-writeback/ux-h-fix2-leaf.log) |
| test-p14-integ-runner.mjs | 0 | 通过 | [日志](regression-rest/serial/cache/test-p14-integ-runner/ux-h-fix2-serial.log) |
| test-p18-integ-deps.mjs | 0 | 通过 | [日志](regression-rest/serial/cache/test-p18-integ-deps/ux-h-fix2-serial.log) |
| test-p18-w4-registration.mjs | 0 | 通过 | [日志](regression-rest/serial/cache/test-p18-w4-registration/ux-h-fix2-serial.log) |
| test-p19-integ-cache-size.mjs | 0 | 通过 | [日志](regression-rest/serial/cache/test-p19-integ-cache-size/ux-h-fix2-serial.log) |
| test-parts-merge-text.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-parts-merge-text/ux-h-fix2-leaf.log) |
| test-parts-ocr-auto-runtime.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-parts-ocr-auto-runtime/ux-h-fix2-leaf.log) |
| test-parts-p11-regression.mjs | 0 | 仅清单 | [日志](regression-rest/legacy-inventory/test-parts-p11-regression/stdout.log) |
| test-parts-perf-real-runtime.mjs | 1 | 失败/限制 | [日志](regression-rest/serial/cache/test-parts-perf-real-runtime/ux-h-fix2-serial.log) |
| test-parts-text-p18-runtime.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-parts-text-p18-runtime/ux-h-fix2-leaf.log) |
| test-parts-text-repair-integration.mjs | 1 | 失败/限制 | [日志](regression-rest/leaf/cache/test-parts-text-repair-integration/ux-h-fix2-leaf.log) |
| test-parts-text-sheet-runtime.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-parts-text-sheet-runtime/ux-h-fix2-leaf.log) |
| test-parts-undo-steps-runtime.mjs | 1 | 失败/限制 | [日志](regression-rest/leaf/cache/test-parts-undo-steps-runtime/ux-h-fix2-leaf.log) |
| test-parts-vector-panel-runtime.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-parts-vector-panel-runtime/ux-h-fix2-leaf.log) |
| test-parts-vector-runner-runtime.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-parts-vector-runner-runtime/ux-h-fix2-leaf.log) |
| test-parts-w5-regression.mjs | 0 | 仅清单 | [日志](regression-rest/legacy-inventory/test-parts-w5-regression/stdout.log) |
| test-psd-export-capability.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-psd-export-capability/ux-h-fix2-leaf.log) |
| test-psd-sticker-group.mjs | 1 | 失败/限制 | [日志](regression-rest/serial/cache/test-psd-sticker-group/ux-h-fix2-serial.log) |
| test-run-task-coverage.mjs | 0 | 通过 | [日志](required/test-run-task-coverage/test.log) |
| test-skill-filter.mjs | 0 | 通过 | [日志](required/test-skill-filter/test.log) |
| test-ux-f-director-recipes.mjs | 0 | 通过 | [日志](required/test-ux-f-director-recipes/test.log) |
| test-ux-f-empty-projects.mjs | 0 | 通过 | [日志](required/test-ux-f-empty-projects/test.log) |
| test-ux-f-take-details.mjs | 0 | 通过 | [日志](required/test-ux-f-take-details/test.log) |
| test-ux-f-walkthrough.mjs | 0 | 通过 | [日志](walkthrough-final.log) |
| test-ux-h-archive.mjs | 0 | 通过 | [日志](required/test-ux-h-archive/test.log) |
| test-ux-h-batch-precheck.mjs | 0 | 通过 | [日志](required/test-ux-h-batch-precheck/test.log) |
| test-ux-h-first-step-adapter.mjs | 0 | 通过 | [日志](required/test-ux-h-first-step-adapter/test.log) |
| test-ux-h-first-step.mjs | 0 | 通过 | [日志](required/test-ux-h-first-step/test.log) |
| test-ux-h-skills.mjs | 0 | 通过 | [日志](required/test-ux-h-skills/test.log) |
| test-ux-h-ui.mjs | 0 | 通过 | [日志](ux-h-ui.log) |
| test-ux-h-validation-adapter.mjs | 0 | 通过 | [日志](required/test-ux-h-validation-adapter/test.log) |
| test-ux-h-validators.mjs | 0 | 通过 | [日志](required/test-ux-h-validators/test.log) |
| test-vector-alpha.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-vector-alpha/ux-h-fix2-leaf.log) |
| test-vector-parts-vision.mjs | 1 | 失败/限制 | [日志](regression-rest/leaf/cache/test-vector-parts-vision/ux-h-fix2-leaf.log) |
| test-vector-rebuild-core.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-vector-rebuild-core/ux-h-fix2-leaf.log) |
| test-vector-rebuild-lifecycle.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-vector-rebuild-lifecycle/ux-h-fix2-leaf.log) |
| test-vector-reference-redraw.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-vector-reference-redraw/ux-h-fix2-leaf.log) |
| test-vector-structure-analysis.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-vector-structure-analysis/ux-h-fix2-leaf.log) |
| test-vector-structure-optimize-fallback-ui.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-vector-structure-optimize-fallback-ui/ux-h-fix2-leaf.log) |
| test-vector-structure-plan.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-vector-structure-plan/ux-h-fix2-leaf.log) |
| test-vector-structure-review.mjs | 0 | 通过 | [日志](regression-rest/leaf/cache/test-vector-structure-review/ux-h-fix2-leaf.log) |
