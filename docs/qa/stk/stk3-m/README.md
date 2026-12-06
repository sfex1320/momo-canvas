# stk3-m：开发版测试服务商验收

基线：`4166487c`；工作区：`G:/Project/momo-wt/stk3-m`。只做 M，未改 Rust、依赖、全局配置、AGENTS 或预期失败策略，未提交、推送或调用真实模型。临时目录、Vite 缓存、测试产物均位于本工作区 G 盘；只使用 3180–3199。

## 实现

- 新增独立本机开发偏好，缺省关闭；设置「关于与更新 → 开发者」可启用，调整延迟、失败方式及随机种子。虚拟服务商只在内存注入，不进入 Settings 数据和配置导出；只有主动选择才可用，自动兜底排除它。
- DEV 动态加载 Canvas 样图、宫格、流式 GIF LZW 编码器、共用清洗器处理的 SVG、MediaRecorder 视频及极小内嵌备用样片。宫格不透明像素 Alpha=254、空白=0；参考图仅允许本地来源，不下载远程图片。
- 图片、视频、资产库和派生图保留来源；结果角标「测试」、悬停说明与资产「测试模型」标签，资产库可以隐藏测试结果。失败不会自动重试或切换到付费备用模型。
- 估价和用量统一为0元，测试不占货币预算，成功/失败次数及 Agent 原请求账本、次数上限均保留。付费模型的价格覆盖和预算判断保持原有行为。
- 发行包清除测试默认及助手偏好；旧节点显式引用时清楚拒绝。生产包保留兼容性拒绝文字、历史测试结果角标和标识字段，防止旧结果被误认。生成实现、开发入口、服务商定义、开发偏好键与样片均未进入生产包。

使用说明：[测试服务商（开发版）](../../../使用说明/测试服务商（开发版）.md)。本服务只有绘画和视频槽；助手对话及 Agent 规划/质检仍用原对话模型。本次没有发起真实 Agent 规划或收费模型请求。

## 验证结果与退出码

| 命令/范围 | 退出码 | 结果 |
| --- | ---: | --- |
| 新规则实现前 RED | 1 | 缺少 mockRules，符合预期；配置测试亦先暴露缺少 policy |
| `node scripts/test-mock-provider.mjs --production` | 0 | 11项主合同；包含配置及14项费用/账本检查，生产包无开发标记或样片 |
| `test-mock-provider-ui.mjs`（真实宿主） | 0 | 10项通过，14张截图，页面错误0，外部请求0 |
| `test-run-task-coverage.mjs` | 0 | 2107异步入口、271任务标记、36 beginTask、8编辑器检查；新增4入口登记 |
| `tsc --noEmit` | 0 | 主回归串行门禁通过，40032ms |
| `npm run build -- --configLoader runner --outDir work/build-cache/stk3-m/dist` | 0 | 主回归实际生产构建通过，32816ms |
| 相关回归首轮 `--normal` | 1 | 100通过、35失败；133叶子+tsc/build，maxParallel=2 |
| 测试宿主补依赖后的定向复跑 `--normal --skip-build` | 1 | 11通过、4失败；其中2是缺夹具smoke、2是APImart宿主缺纯模块 |
| APImart两项最后复跑 `--normal --skip-build --outside-only` | 0 | 2通过，业务断言未改 |
| 最后唯一一次 `--normal --bundle-check` | 0 | 111可探测项通过、0失败；22项静态工具不支持，19项仅部分探测（不能当作完整测试通过） |

按测试名合并最后结果为 **108通过、27缺夹具失败**，不是单次全绿回归。源码在主回归运行期间未改变；后续仅修复测试抽取/VM宿主缺失的真实纯函数依赖，按风险复用既有通过结果。所有每项退出码、原日志位置及源文件SHA见 [summary.json](summary.json)，首轮见 [regression-initial.json](regression-initial.json)，复跑见 [regression/recheck.json](regression/recheck.json) 与 [regression/recheck-final.json](regression/recheck-final.json)。

生产包扫描写在新测试的 `--production` 分支：遍历实际 dist，检查开发模块文件名、开发偏好键、服务商/模型/入口标记、WebM文件和备用样片独特的96字符base64前缀。扫描通过不依赖空目录；断言必须存在JS产物。构建有既有分包体积/动态导入警告；Node配置测试CJS编译会提示 import.meta.hot 为空，未影响DEV/生产边界断言。

## 界面与媒体实测

| 原来 | 当前实测 |
| --- | --- |
| 没有免费测试服务商 | 默认不显示，开启后立即可显式选择；关闭不自动换付费模型 |
| 生图流程需真实模型或纯离线替身 | 原节点+运行器出512×512本地PNG，多张成组收录；0元、成功失败次数增加 |
| 表情包需付费整图 | 实际模板生成2048×2048透明整图，按对象切9张，建组、本地配字可见、ZIP包含9张透明PNG |
| 透明/键色切分不易免费复测 | 键色3×3切9，透明4×4切16，源Alpha只含254或0/254 |
| GIF没有可用本地编码器 | 原生ImageDecoder解码2帧及16帧，帧图不同、每帧60000微秒；独立LZW解码覆盖9–12位和字典重置 |
| 视频流程需真实服务 | 原视频节点返回可解码1024×576 WebM；无MediaRecorder时320×180/2秒样片可解码且有水印 |
| 报错重试难免费验收 | 第一次失败进入节点与报错中心，手动重试成功；取消/超时/种子随机复现，无自动备用请求 |

视频录制最长30秒并需实际录制时间；备用样片规格固定，会明确报告差异。补充验证 recorder 构造失败时释放已创建的流轨道。GIF逐帧编码，避免同时保留16张大图原始像素。

截图：[浅色设置](ui/developer-settings-light-1280.png)、[深色窄窗设置](ui/developer-settings-dark-760.png)、[黑色窄窗9张表情与配字](ui/sticker-group-black-760.png)、[报错中心](ui/first-failure-error-center.png)、[视频结果](ui/test-video-result.png)。完整三主题×1280/760截图与媒体事实在 [ui/results.json](ui/results.json)。前期UI尝试失败保留 attempt 记录；最终JSON已用主回归同一补丁下10/10通过结果替换，不能把旧尝试当成通过。

## 既有测试宿主改动理由

未修改既有业务断言、门槛、测试样本或预期结果。仅以下依赖/编译环境改动：

| 文件 | 理由 |
| --- | --- |
| test-agent-derived-models / model-cost-context / paid-models / image-output-options | AST抽取的 settings 选择器引用新增纯 policy，导入真实实现 |
| test-local-mcp / local-mcp-processing | AST抽取注入函数引用新增 isMockProvider，导入真实实现 |
| test-agent-image-edit-rework / test-gpt-image-26-runner / test-image-gen-diagnostics | AST抽取 runner 引用新增 isMockCard，导入真实实现 |
| test-agent-multi-submit-guard | 注入真实纯 isMockCard，不放行执行边界 |
| test-scene-runner / test-agent-paid-enhance-chain | 真实模块白名单/导出增加 policy，旧执行桩仍保持拒绝 |
| test-agent-media-offline-chain | 抽取执行函数环境导出真实 isMockCard |
| test-agent-video-plan-options | 抽取函数缺少 MEDIA_PROMPT_RULES，导出原模块常量及真实 isMockCard |
| test-gpt-image-26 / test-image-request-compat | 显式DEV=false，验证原生产协议，避免DEV实现触发不相关替身缺导出 |
| test-apimart-frame-upload-lifecycle / test-director-apimart-frame-lifecycle | CJS VM按生产编译DEV=false，并放行真实无网络的 mediaPromptExecution/mediaText 与policy；仍严格拦截未允许的执行边界 |

新测试自身修复了GIF编码位宽错误和质量/资源问题：首次浏览器原生解码暴露帧不完整，修正LZW位宽增长并追加独立解码；2帧动图必须不同；录制器异常释放流。UI宿主仅修正标题栏占位、初始化竞态、依赖预打包与选择器等待，不改变产品断言。

## 缺夹具：需要主仓补跑

以下27项均保留失败，不改成预期失败，不伪造或跨工作区读取夹具。表中是本轮实际遇到的首个缺失文件；恢复对应历史夹具目录后可能继续读取同目录其他文件。矢量浏览器项因缺PNG先解码失败后等待控件超时，未通过。

| 测试 | 缺少文件 |
| --- | --- |
| test-agent-append-landing-consistency.mjs | `work/agent-runs/20261103-codex-runtime/fixtures/codex-run-unlanded-append.json` |
| test-agent-append-landing-ready-entry.mjs | `work/agent-runs/20261103-codex-runtime/fixtures/codex-run-unlanded-append.json` |
| test-agent-asset-handle-recovery.mjs | `work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-disposition-tools-first.json` |
| test-agent-goal-answer-scope.mjs | `work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run3-after-answers.json` |
| test-agent-goal-board-criteria.mjs | `work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run5-board-criterion.json` |
| test-agent-goal-complete-race.mjs | `work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run8-complete-race.json` |
| test-agent-goal-correction-segment.mjs | `work/agent-runs/20261102-m1-resume/fixtures/m1-correction-limit-20261103.json` |
| test-agent-goal-evidence-facts.mjs | `work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run5-final.json` |
| test-agent-goal-media-evidence.mjs | `work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run5-evidence.json` |
| test-agent-goal-observation-dispatch.mjs | `work/agent-runs/20261102-m1-resume/fixtures/m1-arrange-unknown-20261103.json` |
| test-agent-goal-process-facts.mjs | `work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run8-process.json` |
| test-agent-goal-review-facts.mjs | `work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run7-review.json` |
| test-agent-goal-review-scope.mjs | `work/agent-runs/20261102-m1-resume/fixtures/m1-stopped-20261103.json` |
| test-agent-goal-text-row-role.mjs | `work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run8-text-rows.json` |
| test-agent-goal-tool-validate-preflight.mjs | `work/agent-runs/20261102-m1-resume/fixtures/m1-arrange-unknown-20261103.json` |
| test-agent-input-group-policy-continuity.mjs | `work/agent-runs/20261019-assistant-convergence/parameter-group-chat-live-actual/returned.json` |
| test-agent-local-execution-scope.mjs | `work/agent-runs/20261028-backlog-completion/m1/native/inspect-m1.mjs` |
| test-agent-local-scope-models-signature.mjs | `work/agent-runs/20261102-m1-resume/fixtures/m1-native-state.json` |
| test-agent-programmatic-delivery-evidence.mjs | `work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-bounded-layout-native-stopped-final.json` |
| test-codex-strict-adapter.mjs | `work/agent-runs/20261103-codex-runtime/fixtures/codex-run-unlanded-append.json` |
| test-gpt-image-26-markup.mjs | `work/build-cache/g26-fixtures/g26-transparent.png` |
| test-parts-mask.mjs | `work/build-cache/parts-fixtures/redraws/manifest.json` |
| test-parts-recognition-runtime.mjs | `work/build-cache/parts-fixtures/real-sheet-fWN2EE.png` |
| test-sticker-split.mjs | `work/build-cache/g26-fixtures/g26-transparent.png` |
| test-vector-parts-vision.mjs | `work/build-cache/parts-fixtures/autumn-poster-screenshot.png` |
| test-p13-integration-runtime.mjs | `work/build-cache/parts-fixtures/real-20261106/job.fixture.json` |
| test-vector-parts-vision-runtime.mjs | `work/build-cache/parts-fixtures/autumn-poster-screenshot.png` |

相关缺夹具失败日志保存在 [regression/](regression/)。`test-sticker-split` 的真实2.6整图切分及14项纯规则已通过，Worker一致性分支缺另一张g26透明夹具；不能用本次提供的真实整图冒充缺失夹具。

主仓恢复夹具后，只需用同一串行驱动 `node scripts/run-p13-integ.mjs --normal --skip-build --outside-only <上述27项>` 补跑；根据主仓实际许可选择自己的QA端口。此工作区不跑真实显卡/ComfyUI/OCR/网络/付费模型和全仓回归。真实Agent规划、桌面tauri环境未验证，主仓若需要仍须按原门禁执行。

## 回归选择清单

用户要求的搜索 `rg -l "injectLocalGgufProviders|resolveModelCard|codex-membership" scripts/test-*.mjs`，另加配置导入导出/ModelPicker搜索，合并108项如下（均列入本轮选择）：

```text
test-agent-append-landing-consistency.mjs
test-agent-append-landing-ready-entry.mjs
test-agent-asset-handle-recovery.mjs
test-agent-canvas-execution-chat-ui.mjs
test-agent-capability-prompt-demand.mjs
test-agent-cold-storage.mjs
test-agent-comfy-availability-guard.mjs
test-agent-conversation-film-post.mjs
test-agent-conversation-runtime.mjs
test-agent-conversation-ui.mjs
test-agent-cost-limit-browser.mjs
test-agent-ctx-planning-entry.mjs
test-agent-derived-cutout.mjs
test-agent-derived-local-chain-cutout-hybrid.mjs
test-agent-derived-media.mjs
test-agent-derived-models.mjs
test-agent-goal-answer-scope.mjs
test-agent-goal-board-criteria.mjs
test-agent-goal-complete-race.mjs
test-agent-goal-correction-segment.mjs
test-agent-goal-evidence-facts.mjs
test-agent-goal-lifecycle-host.mjs
test-agent-goal-local-model-scope.mjs
test-agent-goal-media-evidence.mjs
test-agent-goal-observation-dispatch.mjs
test-agent-goal-process-facts.mjs
test-agent-goal-review-facts.mjs
test-agent-goal-review-scope.mjs
test-agent-goal-text-row-role.mjs
test-agent-goal-tool-validate-preflight.mjs
test-agent-goal-w16f.mjs
test-agent-goalrun-strict-schema.mjs
test-agent-group-reference-video-frames.mjs
test-agent-image-count.mjs
test-agent-image-edit-rework.mjs
test-agent-image-output-options.mjs
test-agent-image-size-policy.mjs
test-agent-initial-manual-video.mjs
test-agent-input-group-policy-continuity.mjs
test-agent-local-execution-scope.mjs
test-agent-local-scope-models-signature.mjs
test-agent-media-integration.mjs
test-agent-media-offline-chain.mjs
test-agent-model-cost-context.mjs
test-agent-multi-chain.mjs
test-agent-multi-parts.mjs
test-agent-native-video-frame-text-group.mjs
test-agent-paid-edits-chain.mjs
test-agent-paid-edits.mjs
test-agent-paid-enhance-chain.mjs
test-agent-paid-lighting-chain.mjs
test-agent-paid-models.mjs
test-agent-planning-timeout-browser.mjs
test-agent-preferences.mjs
test-agent-programmatic-delivery-evidence.mjs
test-agent-prompt-hygiene.mjs
test-agent-routing.mjs
test-agent-run-preset.mjs
test-agent-schema-regex-support.mjs
test-agent-video-plan-options.mjs
test-apimart-frame-upload-lifecycle.mjs
test-board-agent-cold-storage-integration.mjs
test-canvas-selected-text-context.mjs
test-canvas-task-execution.mjs
test-canvas-task-runner.mjs
test-canvas-task-runtime.mjs
test-canvas-wire-apply.mjs
test-chat-vision-ui.mjs
test-chat-vision.mjs
test-codex-default-toggle.mjs
test-codex-generation-confirm.mjs
test-codex-key-order.mjs
test-codex-recovery-adoption.mjs
test-codex-strict-adapter.mjs
test-codex-strict-required.mjs
test-codex-structured-output.mjs
test-director-apimart-frame-lifecycle.mjs
test-director-p1-timeline.mjs
test-director-visual-review.mjs
test-edit-resolution-compose.mjs
test-gpt-image-26-markup.mjs
test-gpt-image-26-runner.mjs
test-image-gen-diagnostics.mjs
test-local-asr.mjs
test-local-mcp-processing.mjs
test-local-mcp.mjs
test-mock-provider-billing.mjs
test-mock-provider-config.mjs
test-onboarding-browser.mjs
test-onboarding.mjs
test-parts-comfy-engine.mjs
test-parts-cross-origin.mjs
test-parts-mask.mjs
test-parts-recognition-runtime.mjs
test-parts-redraw-background.mjs
test-poster-pipeline.mjs
test-poster-planner.mjs
test-poster-recognition-controls.mjs
test-provider-routing.mjs
test-proxy-core.mjs
test-scene-runner.mjs
test-scene-runtime.mjs
test-semantic-cutout-flow.mjs
test-vector-parts-vision.mjs
test-vector-rebuild-ui-actions.mjs
test-vector-reference.mjs
test-vector-structure-review.mjs
test-voice-input.mjs
```

再加入全部GPT Image 2.6、表情包、相关image识别与预算/结果测试，显式选择共126项，驱动追加7项固定smoke；完整列表在 [selected-tests.json](selected-tests.json)。

## 改动文件

39个源码文件（含7个新增）、25个测试/登记文件（含6个新增），另加使用说明与本目录证据。准确列表：

```text
scripts/qa/mock-provider-ui.html
scripts/qa/mock-provider-ui.tsx
scripts/run-task-coverage.json
scripts/test-agent-derived-models.mjs
scripts/test-agent-image-edit-rework.mjs
scripts/test-agent-image-output-options.mjs
scripts/test-agent-media-offline-chain.mjs
scripts/test-agent-model-cost-context.mjs
scripts/test-agent-multi-submit-guard.mjs
scripts/test-agent-paid-enhance-chain.mjs
scripts/test-agent-paid-models.mjs
scripts/test-agent-video-plan-options.mjs
scripts/test-apimart-frame-upload-lifecycle.mjs
scripts/test-director-apimart-frame-lifecycle.mjs
scripts/test-gpt-image-26-runner.mjs
scripts/test-gpt-image-26.mjs
scripts/test-image-gen-diagnostics.mjs
scripts/test-image-request-compat.mjs
scripts/test-local-mcp-processing.mjs
scripts/test-local-mcp.mjs
scripts/test-mock-provider-billing.mjs
scripts/test-mock-provider-config.mjs
scripts/test-mock-provider-ui.mjs
scripts/test-mock-provider.mjs
scripts/test-scene-runner.mjs
src/core/agentEngine.ts
src/core/agentRuntime/imageRequestLedger.ts
src/core/agentRuntime/models.ts
src/core/agentRuntime/multiStepRunner.ts
src/core/canvasTask/execution.ts
src/core/canvasTask/paidImageRequest.ts
src/core/capability/budget.ts
src/core/derivedOutputFields.ts
src/core/dev/mockGif.ts
src/core/dev/mockMedia.ts
src/core/dev/mockPreferences.ts
src/core/dev/mockRules.ts
src/core/dev/mockSample.ts
src/core/imageCount.ts
src/core/mockProviderPolicy.ts
src/core/modelMeta.ts
src/core/pricing.ts
src/core/retry.ts
src/core/runner.ts
src/core/services/imageGen.ts
src/core/services/videoGen.ts
src/core/stickerWorkflow.ts
src/core/stores/agentStore.ts
src/core/stores/assetStore.ts
src/core/stores/settingsStore.ts
src/core/stores/usageStore.ts
src/core/types.ts
src/modules/assets/AssetLibrary.tsx
src/modules/canvas/SmartCanvas.tsx
src/modules/canvas/nodes/EnhanceLocalNode.tsx
src/modules/canvas/nodes/ImageGenNode.tsx
src/modules/canvas/nodes/ImageNode.tsx
src/modules/canvas/nodes/VideoGenNode.tsx
src/modules/canvas/nodes/VideoNode.tsx
src/modules/settings/DeveloperMockCard.tsx
src/modules/settings/cfgIO.ts
src/modules/settings/tabs/AboutTab.tsx
src/ui/ModelPicker.tsx
src/ui/PopSelect.tsx
```
