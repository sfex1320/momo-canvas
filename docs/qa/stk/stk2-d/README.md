# stk2-d：生成期间主线程卡顿

模拟目标达标：等待段最长主线程任务 **143.0ms**（目标≤200ms），单图处理含其触发的已排队保存最慢 **113.9ms**（目标≤300ms）。两轮上下文指纹与基线逐字相同。

仅本工作区；基线`4752c0ab`。未提交、未推送；不改Rust、提示词、助手面板、runner结果地址或持久化格式。

## 实施

- 指纹保留旧normalize/JSON/FNV/DJB算法；完整规范化文本≥64KiB用LRU缓存，32项/32Mi UTF-16字符上限，超大单项不缓存。没有按可变对象身份缓存。
- deliveryEvidence每轮复制一次容器并共享不可变字符串；后续守卫做结构和值比较，长图不再重复深拷贝/JSON/FNV。为保持原上下文指纹与布局拒绝语义，保留全画布字段容器的检查范围，相关资产仍只取本run。任务输入/输出签名每轮各算一次。嵌套原地改稿、同长度图片替换、位置、顺序、边、资产、会话和任务变化仍拒绝。
- 在途订阅忽略数据引用不变的位置/选中/视口变化；数据与连线变化同帧合并。切板或原任务移除立即停止，取消订阅后排队回调无效。原调度/提交边界继续独立核验。
- changeAgentRun只完整隔离目标一次，保留其他run引用；复用未变run的逐项验证，集合检查、节点归属和含跨run依赖的批量输入/选模验证继续执行。通用changeAgentRuns仍全量隔离和验证。
- 生成期间进度共用不被反复推迟的两秒定时器，最后一个生成节点结束立即保存；严格flush、saveSeq和写盘队列保持。
- 保留Agent记录backup→主文件→公开状态的严格顺序；不做破坏prepared持久边界的备份防抖。保留图库两次目录认领及字节回读，避免并发创建不同格式/同名冲突漏检。未改变results/history为资产地址：低风险优化已达标，无需扩大读取影响面。

## 复现与前后实测

`test-agent-run-main-thread.mjs`通过git show只读加载原基线函数，执行真实deliveryEvidence、完整证据构造、指纹、在途订阅、updateData与保存队列。9节点各1,600,029字符媒体，结果/历史重复引用，8路模拟出图、2轮证据、80次文件读取守卫；文件端口与模型隔离。Chromium PerformanceObserver(longtask)；首次模块装载和造数不计等待阶段。服务只接受MOMO_QA_PORT合法值，真实运行3060。

| 热点 | 改前ms | 改后ms | 说明 |
| --- | ---: | ---: | --- |
| 等待阶段最长longtask | 1128.0 | 143.0 | 所有等待段长任务≤200ms |
| 一轮取证总耗时 | 9872.8 | 232.8 | 含模拟异步文件等待；不等于单段阻塞 |
| 重复来源守卫 | 176.7 | 0.3 | 原语义保留，不再全画布重复hash |
| 同值长文本指纹（热，最慢） | 4.7 | 1.6 | 首次冷算仍保留旧算法 |
| 六次拖动/选中通知一组 | 24.7 | 0.3 | 不计算在途签名 |
| changeAgentRun（独立Node测量） | 31.0 | 26.0 | 两个约402KB总控记录；完整root克隆4→1 |
| 单图处理含其触发的保存 | 0.3 | 113.9 | 改前结束后延迟保存；改后最后一图立即写，仍≤300ms |
| 最后严格flush | 123.2 | 54.1 | 改后此前已立即保存，不能据此宣称单次JSON序列化提速 |
| 图库目录/回读、解码、HTTP脱敏 | — | — | 未改，未单独量化真实原生IO/解码 |

单加指纹缓存的中间测量仍有655ms长任务、取证5783.1ms（未达标）；追加容器快照后单轮216.5ms、守卫0.4ms，达到等待长任务目标，再接入订阅与保存优化。完整前后JSON见本目录。

红测：指纹重复计算仍有2,400,098次Math.imul；订阅20次拖动仍重算20次；生成保存按700ms而非两秒；目标/peer各完整克隆2次。对应新测试随后通过。

注意：收图分段最后加入等待该图触发的保存队列；旧版此时没有自动保存，前版该项0.3ms，因此最终flush另列，避免把延后工作误称为快。真实PNG下载/解码、Tauri IPC、真实OpenAI运行与桌面手感未验证。

## 修改文件

- `docs/qa/stk/stk2-d/README.md`
- `docs/qa/stk/stk2-d/bundle-check.json`
- `docs/qa/stk/stk2-d/performance-baseline.json`
- `docs/qa/stk/stk2-d/performance-final.json`
- `docs/qa/stk/stk2-d/store-performance.json`
- `docs/qa/stk/stk2-d/summary.json`
- `docs/使用说明/MOMO创作助手-使用说明.md`
- `scripts/qa/actual-agent-fingerprint.mjs`
- `scripts/qa/agent-test-support.mjs`
- `scripts/run-task-coverage.json`
- `scripts/test-agent-board-subscription.mjs`
- `scripts/test-agent-derived-manual-media.mjs`
- `scripts/test-agent-fingerprint-cache.mjs`
- `scripts/test-agent-goal-evidence-guard-diag.mjs`
- `scripts/test-agent-planning-output-boundary.mjs`
- `scripts/test-agent-rework-cas.mjs`
- `scripts/test-agent-run-main-thread.mjs`
- `scripts/test-agent-run-store-performance.mjs`
- `scripts/test-agent-runtime-conversation-guards.mjs`
- `scripts/test-agent-skill-contracts.mjs`
- `scripts/test-board-passive-measurement-persistence.mjs`
- `scripts/test-board-running-save.mjs`
- `src/core/agentRuntime/fingerprint.ts`
- `src/core/agentRuntime/goalSupervisorHost.ts`
- `src/core/agentRuntime/runtime.ts`
- `src/core/agentRuntime/store.ts`
- `src/core/stores/boardStore.ts`

## 测试命令与结果

所有驱动均`--normal`，只运行一个驱动，初次2路/1浏览器，返修1路。TEMP/TMP/TMPDIR与产物均在`work/build-cache/stk2-d`。完整选择清单由指定rg条件、全部test-agent-goal-delivery*、test-board-*及调度/runner/新测试/覆盖守卫合并。

- `node scripts/test-agent-run-main-thread.mjs --record-baseline`：退出 0
- `node scripts/test-agent-run-main-thread.mjs`：退出 0
- `node scripts/run-p13-integ.mjs --normal <selected-tests.txt>`：退出 1；164个叶子测试，另含tsc/build；首次7个宿主失败已修，最终只剩50项缺夹具
- `node scripts/run-p13-integ.mjs --normal --family=agent <9项返修测试>`：退出 1；7项通过，2项续修后直接重跑通过；tsc/build均0
- `node scripts/test-agent-derived-manual-media.mjs; node scripts/test-agent-runtime-conversation-guards.mjs; node scripts/test-run-task-coverage.mjs（逐个串行）`：退出 0
- `node scripts/run-p13-integ.mjs --normal --bundle-check <selected-tests.txt + test-agent-run-main-thread.mjs>`：退出 0；119项静态打包通过、0失败；46项静态不支持，33项部分覆盖，不当作业务通过
- `tsc（驱动执行）`：退出 0
- `vite build --configLoader runner --config scripts/qa/p18-integ-build.config.mjs --outDir work/build-cache/stk2-d/regression/dist`：退出 0

初次164个叶子测试：107通过、57失败；7个宿主问题修正后全部重跑通过，最终 **115项通过（含新性能场景）、50项缺夹具失败**。没有把缺夹具记成通过，也没有修改策略/预期失败登记。初次驱动带入了7项现有冒烟，其中矢量部件界面测试缺图片，解码后超时；不在本轮补造。

### 已有测试/宿主调整理由

- actual-agent-fingerprint、rework-cas、skill-contracts、runtime-conversation-guards：原本只抽取一个函数，新增模块私有缓存后必须编译完整真实纯模块；原指纹定值、拒绝和归属断言均未改。
- board-passive-measurement-persistence：仅调整persist函数的AST截取起始文本，原保存/尺寸/视口断言不变。
- goal-evidence-guard-diag：原断言不变，增加同长度长图、嵌套原地改稿和JSON数组空值语义用例。
- agent-test-support：CJS评估中import.meta.url为空，统一从当前工作区package.json解析工具依赖；补接现有真实estimateAgentCostLimit纯读取，执行端口仍拒绝。
- derived-manual-media：现有Host抽取漏estimateAgentCostLimit，补真实估算导入；未提供的模型估价仍明确拒绝，不虚构免费价格。
- planning-output-boundary：AST白名单补原有agentPlanningRejection纯守卫；未知结果/预算/次数断言不变。
- 新增测试先红后绿；未放宽任何已有业务断言、门槛或schema。run-task-coverage新增审计说明，没有新增独立生成异步入口。

### 逐项最终退出码

| 测试 | 退出码 | 备注 |
| --- | ---: | --- |
| `build` | 0 | 通过 |
| `test-agent-action-parse-trailing.mjs` | 0 | 通过 |
| `test-agent-action-validation-feedback.mjs` | 0 | 通过 |
| `test-agent-append-landing-consistency.mjs` | 1 | 缺夹具，主仓补跑 |
| `test-agent-append-landing-ready-entry.mjs` | 1 | 缺夹具，主仓补跑 |
| `test-agent-arrange-precondition.mjs` | 1 | 缺夹具，主仓补跑 |
| `test-agent-asset-handle-recovery.mjs` | 1 | 缺夹具，主仓补跑 |
| `test-agent-bible-current-source-contract.mjs` | 1 | 缺夹具，主仓补跑 |
| `test-agent-board-subscription.mjs` | 0 | 通过 |
| `test-agent-codex-receipts.mjs` | 0 | 通过 |
| `test-agent-cold-storage.mjs` | 0 | 通过 |
| `test-agent-comfy-availability-guard.mjs` | 0 | 通过 |
| `test-agent-comfy-mapped-batch-store.mjs` | 0 | 通过 |
| `test-agent-comfy-mapped-batch.mjs` | 0 | 通过 |
| `test-agent-comfy-ordered-input.mjs` | 0 | 通过 |
| `test-agent-comfy-parameters.mjs` | 0 | 通过 |
| `test-agent-comfy-recovery.mjs` | 0 | 通过 |
| `test-agent-content-persistence.mjs` | 0 | 通过 |
| `test-agent-conversation-adopt-current.mjs` | 1 | 缺夹具，主仓补跑 |
| `test-agent-conversation-decision-scope.mjs` | 0 | 通过 |
| `test-agent-conversation-group-tools.mjs` | 0 | 通过 |
| `test-agent-conversation-image-count.mjs` | 0 | 通过 |
| `test-agent-conversation-manual-media.mjs` | 0 | 通过 |
| `test-agent-conversation-media-recovery.mjs` | 1 | 缺夹具，主仓补跑 |
| `test-agent-conversation-media-tools.mjs` | 0 | 通过 |
| `test-agent-conversation-parameter-tools.mjs` | 0 | 通过 |
| `test-agent-conversation-runtime.mjs` | 0 | 通过 |
| `test-agent-conversation-ui.mjs` | 0 | 通过 |
| `test-agent-cost-limit-browser.mjs` | 0 | 通过 |
| `test-agent-creative-scope.mjs` | 0 | 通过 |
| `test-agent-ctx-planning-entry.mjs` | 0 | 通过 |
| `test-agent-ctx-replay.mjs` | 0 | 通过 |
| `test-agent-derived-grid-context.mjs` | 0 | 通过 |
| `test-agent-derived-manual-media.mjs` | 0 | 通过 |
| `test-agent-derived-output-signature.mjs` | 0 | 通过 |
| `test-agent-derived-recovery.mjs` | 0 | 通过 |
| `test-agent-derived-sections.mjs` | 0 | 通过 |
| `test-agent-design-variant-rework.mjs` | 1 | 缺夹具，主仓补跑 |
| `test-agent-director-bridge.mjs` | 0 | 通过 |
| `test-agent-explanation-contract.mjs` | 1 | 缺夹具，主仓补跑 |
| `test-agent-explanation-review-schema-integration.mjs` | 1 | 缺夹具，主仓补跑 |
| `test-agent-explanation-review-schema.mjs` | 1 | 缺夹具，主仓补跑 |
| `test-agent-explanation-review-scope.mjs` | 1 | 缺夹具，主仓补跑 |
| `test-agent-fingerprint-cache.mjs` | 0 | 通过 |
| `test-agent-foreign-group-adoption.mjs` | 0 | 通过 |
| `test-agent-foreign-media-owner.mjs` | 0 | 通过 |
| `test-agent-generic-text-body.mjs` | 1 | 缺夹具，主仓补跑 |
| `test-agent-goal-answer-scope.mjs` | 1 | 缺夹具，主仓补跑 |
| `test-agent-goal-append-scope.mjs` | 1 | 缺夹具，主仓补跑 |
| `test-agent-goal-asset-handle-observation.mjs` | 0 | 通过 |
| `test-agent-goal-board-criteria.mjs` | 1 | 缺夹具，主仓补跑 |
| `test-agent-goal-catalog-scope.mjs` | 0 | 通过 |
| `test-agent-goal-complete-race.mjs` | 1 | 缺夹具，主仓补跑 |
| `test-agent-goal-context-budget.mjs` | 0 | 通过 |
| `test-agent-goal-context-continuation.mjs` | 0 | 通过 |
| `test-agent-goal-context-resume.mjs` | 0 | 通过 |
| `test-agent-goal-context-size.mjs` | 0 | 通过 |
| `test-agent-goal-correction-segment.mjs` | 1 | 缺夹具，主仓补跑 |
| `test-agent-goal-decision-schema.mjs` | 0 | 通过 |
| `test-agent-goal-delivery-finalization.mjs` | 1 | 缺夹具，主仓补跑 |
| `test-agent-goal-delivery.mjs` | 0 | 通过 |
| `test-agent-goal-evidence-facts.mjs` | 1 | 缺夹具，主仓补跑 |
| `test-agent-goal-evidence-guard-diag.mjs` | 0 | 通过 |
| `test-agent-goal-known-decision-recovery.mjs` | 1 | 缺夹具，主仓补跑 |
| `test-agent-goal-known-stop-resume.mjs` | 0 | 通过 |
| `test-agent-goal-layout-coverage.mjs` | 0 | 通过 |
| `test-agent-goal-layout-source-scope.mjs` | 1 | 缺夹具，主仓补跑 |
| `test-agent-goal-lifecycle-host.mjs` | 0 | 通过 |
| `test-agent-goal-media-evidence.mjs` | 1 | 缺夹具，主仓补跑 |
| `test-agent-goal-model-context.mjs` | 0 | 通过 |
| `test-agent-goal-observation-dispatch.mjs` | 1 | 缺夹具，主仓补跑 |
| `test-agent-goal-preflight.mjs` | 1 | 缺夹具，主仓补跑 |
| `test-agent-goal-process-facts.mjs` | 1 | 缺夹具，主仓补跑 |
| `test-agent-goal-production-loop.mjs` | 0 | 通过 |
| `test-agent-goal-quality-upstream.mjs` | 1 | 缺夹具，主仓补跑 |
| `test-agent-goal-review-facts.mjs` | 1 | 缺夹具，主仓补跑 |
| `test-agent-goal-review-scope.mjs` | 1 | 缺夹具，主仓补跑 |
| `test-agent-goal-rework-eligibility.mjs` | 1 | 缺夹具，主仓补跑 |
| `test-agent-goal-stop-reason.mjs` | 0 | 通过 |
| `test-agent-goal-text-row-role.mjs` | 1 | 缺夹具，主仓补跑 |
| `test-agent-goal-tool-validate-preflight.mjs` | 1 | 缺夹具，主仓补跑 |
| `test-agent-goal-w16f.mjs` | 0 | 通过 |
| `test-agent-goalrun-history.mjs` | 0 | 通过 |
| `test-agent-goalrun-replay.mjs` | 0 | 通过 |
| `test-agent-group-output-bindings.mjs` | 0 | 通过 |
| `test-agent-group-reference-ordered.mjs` | 0 | 通过 |
| `test-agent-group-reference-replacement.mjs` | 0 | 通过 |
| `test-agent-group-reference-video-frames.mjs` | 0 | 通过 |
| `test-agent-group-reference-video.mjs` | 0 | 通过 |
| `test-agent-image-count.mjs` | 0 | 通过 |
| `test-agent-image-edit-rework.mjs` | 0 | 通过 |
| `test-agent-image-output-checks.mjs` | 0 | 通过 |
| `test-agent-image-output-options.mjs` | 0 | 通过 |
| `test-agent-image-request-persistence.mjs` | 0 | 通过 |
| `test-agent-initial-manual-video.mjs` | 0 | 通过 |
| `test-agent-local-execution-scope.mjs` | 1 | 缺夹具，主仓补跑 |
| `test-agent-local-scope-models-signature.mjs` | 1 | 缺夹具，主仓补跑 |
| `test-agent-local-vision-capabilities.mjs` | 0 | 通过 |
| `test-agent-manual-group-bindings.mjs` | 1 | 缺夹具，主仓补跑 |
| `test-agent-manual-group-repeat.mjs` | 0 | 通过 |
| `test-agent-manual-preserved-output.mjs` | 1 | 缺夹具，主仓补跑 |
| `test-agent-media-offline-chain.mjs` | 0 | 通过 |
| `test-agent-middle-input-director.mjs` | 0 | 通过 |
| `test-agent-multi-human.mjs` | 0 | 通过 |
| `test-agent-multi-submit-guard.mjs` | 0 | 通过 |
| `test-agent-native-video-frame-text-group.mjs` | 0 | 通过 |
| `test-agent-output-host-scope.mjs` | 0 | 通过 |
| `test-agent-output-recovery-controller.mjs` | 0 | 通过 |
| `test-agent-output-source-identity.mjs` | 1 | 缺夹具，主仓补跑 |
| `test-agent-p18-g2.mjs` | 0 | 通过 |
| `test-agent-p19-layout.mjs` | 0 | 通过 |
| `test-agent-planning-output-boundary.mjs` | 0 | 通过 |
| `test-agent-planning-timeout-browser.mjs` | 0 | 通过 |
| `test-agent-planreq-entry.mjs` | 0 | 通过 |
| `test-agent-produced-group-video-frames.mjs` | 0 | 通过 |
| `test-agent-programmatic-delivery-evidence.mjs` | 1 | 缺夹具，主仓补跑 |
| `test-agent-read-output-preflight.mjs` | 0 | 通过 |
| `test-agent-replacement-source-paths.mjs` | 1 | 缺夹具，主仓补跑 |
| `test-agent-review-policy-scope.mjs` | 0 | 通过 |
| `test-agent-review-stability.mjs` | 0 | 通过 |
| `test-agent-rework-cas.mjs` | 0 | 通过 |
| `test-agent-rework-scope-preservation.mjs` | 0 | 通过 |
| `test-agent-run-feed-delivery-view.mjs` | 1 | 缺夹具，主仓补跑 |
| `test-agent-run-main-thread.mjs` | 0 | 通过 |
| `test-agent-run-store-performance.mjs` | 0 | 通过 |
| `test-agent-runtime-conversation-guards.mjs` | 0 | 通过 |
| `test-agent-runtime.mjs` | 0 | 通过 |
| `test-agent-schema-regex-support.mjs` | 0 | 通过 |
| `test-agent-script-default-review-resume.mjs` | 1 | 缺夹具，主仓补跑 |
| `test-agent-script-narrative-review.mjs` | 1 | 缺夹具，主仓补跑 |
| `test-agent-semantic-canvas-sections.mjs` | 1 | 缺夹具，主仓补跑 |
| `test-agent-semantic-work-sections.mjs` | 1 | 缺夹具，主仓补跑 |
| `test-agent-shared-output.mjs` | 0 | 通过 |
| `test-agent-skill-contracts.mjs` | 0 | 通过 |
| `test-agent-static-text-chat.mjs` | 0 | 通过 |
| `test-agent-text-feedback-scope.mjs` | 1 | 缺夹具，主仓补跑 |
| `test-agent-text-only-task-scope.mjs` | 1 | 缺夹具，主仓补跑 |
| `test-agent-text-review-upstream.mjs` | 1 | 缺夹具，主仓补跑 |
| `test-agent-user-call-limits.mjs` | 0 | 通过 |
| `test-agent-video-context-group-batch.mjs` | 0 | 通过 |
| `test-agent-video-frame-batch-input.mjs` | 0 | 通过 |
| `test-agent-video-plan-options.mjs` | 0 | 通过 |
| `test-board-agent-cold-storage-integration.mjs` | 0 | 通过 |
| `test-board-agent-cold-storage-ui.mjs` | 0 | 通过 |
| `test-board-empty-video-slot.mjs` | 0 | 通过 |
| `test-board-explicit-revision.mjs` | 0 | 通过 |
| `test-board-passive-measurement-persistence.mjs` | 0 | 通过 |
| `test-board-running-save.mjs` | 0 | 通过 |
| `test-board-save-perf.mjs` | 0 | 通过 |
| `test-board-save-snapshot.mjs` | 0 | 通过 |
| `test-board-selectors.mjs` | 0 | 通过 |
| `test-codex-credits-precheck.mjs` | 0 | 通过 |
| `test-codex-recovery-adoption.mjs` | 0 | 通过 |
| `test-codex-schema-types.mjs` | 0 | 通过 |
| `test-codex-strict-adapter.mjs` | 1 | 缺夹具，主仓补跑 |
| `test-director-prompt-review.mjs` | 0 | 通过 |
| `test-negative-image-reconcile.mjs` | 0 | 通过 |
| `test-p13-integ-driver.mjs` | 0 | 通过 |
| `test-p13-integration-runtime.mjs` | 1 | 缺夹具，主仓补跑 |
| `test-parts-vector-runner-runtime.mjs` | 0 | 通过 |
| `test-run-chips-runtime.mjs` | 0 | 通过 |
| `test-run-flow-outcome.mjs` | 0 | 通过 |
| `test-run-task-coverage.mjs` | 0 | 通过 |
| `test-runner-nested-groups.mjs` | 0 | 通过 |
| `test-vector-parts-vision-runtime.mjs` | 1 | 缺夹具，主仓补跑 |
| `test-vector-structure-optimize.mjs` | 0 | 通过 |
| `tsc` | 0 | 通过 |

## Claude在主仓补跑

以下均为现有原路径，未读写工作区外项目文件，也未制造替代夹具。

| 测试 | 缺失路径 |
| --- | --- |
| `test-agent-append-landing-consistency.mjs` | `G:/Project/momo-wt/stk2-d/work/agent-runs/20261103-codex-runtime/fixtures/codex-run-unlanded-append.json` |
| `test-agent-append-landing-ready-entry.mjs` | `G:/Project/momo-wt/stk2-d/work/agent-runs/20261103-codex-runtime/fixtures/codex-run-unlanded-append.json` |
| `test-agent-arrange-precondition.mjs` | `G:/Project/momo-wt/stk2-d/work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run6-arrange.json` |
| `test-agent-asset-handle-recovery.mjs` | `G:/Project/momo-wt/stk2-d/work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-disposition-tools-first.json` |
| `test-agent-bible-current-source-contract.mjs` | `G:/Project/momo-wt/stk2-d/work/agent-runs/20261026-scene-authorized-continuation/native/actual-completed.json` |
| `test-agent-conversation-adopt-current.mjs` | `G:/Project/momo-wt/stk2-d/work/agent-runs/20261018-v2-open-source/transitive-output-worker/test-transitive-output.mjs` |
| `test-agent-design-variant-rework.mjs` | `G:/Project/momo-wt/stk2-d/work/agent-runs/20261025-design-conversation/native-scope-fixed/actual-result.json` |
| `test-agent-explanation-contract.mjs` | `G:/Project/momo-wt/stk2-d/work/agent-runs/20261027-autonomy-native-acceptance/isolated-content-explanation/work/revision27b-fixture.json` |
| `test-agent-explanation-review-schema-integration.mjs` | `G:/Project/momo-wt/stk2-d/work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-note-v13-structured-review-settled.json` |
| `test-agent-explanation-review-schema.mjs` | `G:/Project/momo-wt/stk2-d/work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-note-v13-structured-review-settled.json` |
| `test-agent-explanation-review-scope.mjs` | `G:/Project/momo-wt/stk2-d/work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-note-v12-review-false.json` |
| `test-agent-generic-text-body.mjs` | `G:/Project/momo-wt/stk2-d/work/agent-runs/20261028-backlog-completion/native/a1-progress-3.json` |
| `test-agent-goal-answer-scope.mjs` | `G:/Project/momo-wt/stk2-d/work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run3-after-answers.json` |
| `test-agent-goal-append-scope.mjs` | `G:/Project/momo-wt/stk2-d/work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/semantic-layout-native-source-before-tools.json` |
| `test-agent-goal-board-criteria.mjs` | `G:/Project/momo-wt/stk2-d/work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run5-board-criterion.json` |
| `test-agent-goal-complete-race.mjs` | `G:/Project/momo-wt/stk2-d/work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run8-complete-race.json` |
| `test-agent-goal-correction-segment.mjs` | `G:/Project/momo-wt/stk2-d/work/agent-runs/20261102-m1-resume/fixtures/m1-correction-limit-20261103.json` |
| `test-agent-goal-delivery-finalization.mjs` | `G:/Project/momo-wt/stk2-d/work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-bounded-layout-native-stopped-final.json` |
| `test-agent-goal-evidence-facts.mjs` | `G:/Project/momo-wt/stk2-d/work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run5-final.json` |
| `test-agent-goal-known-decision-recovery.mjs` | `G:/Project/momo-wt/stk2-d/work/agent-runs/20261027-autonomy-native-acceptance/native-7-durable-run.json` |
| `test-agent-goal-layout-source-scope.mjs` | `G:/Project/momo-wt/stk2-d/work/agent-runs/20261027-autonomy-native-acceptance/run-boot8-rework-result.json` |
| `test-agent-goal-media-evidence.mjs` | `G:/Project/momo-wt/stk2-d/work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run5-evidence.json` |
| `test-agent-goal-observation-dispatch.mjs` | `G:/Project/momo-wt/stk2-d/work/agent-runs/20261102-m1-resume/fixtures/m1-arrange-unknown-20261103.json` |
| `test-agent-goal-preflight.mjs` | `G:/Project/momo-wt/stk2-d/work/agent-runs/20261027-autonomy-native-acceptance/preflight-scope.json` |
| `test-agent-goal-process-facts.mjs` | `G:/Project/momo-wt/stk2-d/work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run8-process.json` |
| `test-agent-goal-quality-upstream.mjs` | `G:/Project/momo-wt/stk2-d/work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run4-unverified.json` |
| `test-agent-goal-review-facts.mjs` | `G:/Project/momo-wt/stk2-d/work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run7-review.json` |
| `test-agent-goal-review-scope.mjs` | `G:/Project/momo-wt/stk2-d/work/agent-runs/20261102-m1-resume/fixtures/m1-stopped-20261103.json` |
| `test-agent-goal-rework-eligibility.mjs` | `G:/Project/momo-wt/stk2-d/work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/run-bad-blocked-rework.json` |
| `test-agent-goal-text-row-role.mjs` | `G:/Project/momo-wt/stk2-d/work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run8-text-rows.json` |
| `test-agent-goal-tool-validate-preflight.mjs` | `G:/Project/momo-wt/stk2-d/work/agent-runs/20261102-m1-resume/fixtures/m1-arrange-unknown-20261103.json` |
| `test-agent-local-execution-scope.mjs` | `G:/Project/momo-wt/stk2-d/work/agent-runs/20261028-backlog-completion/m1/native/inspect-m1.mjs` |
| `test-agent-local-scope-models-signature.mjs` | `G:/Project/momo-wt/stk2-d/work/agent-runs/20261102-m1-resume/fixtures/m1-native-state.json` |
| `test-agent-manual-group-bindings.mjs` | `G:/Project/momo-wt/stk2-d/work/agent-runs/20261018-v2-open-source/group-cascade-worker/test-group-cascade.mjs` |
| `test-agent-manual-preserved-output.mjs` | `G:/Project/momo-wt/stk2-d/work/agent-runs/20261025-gallery-pair-native/tail-recovery/initial-read.json` |
| `test-agent-output-source-identity.mjs` | `G:/Project/momo-wt/stk2-d/work/agent-runs/20261026-unbounded-p0p1/comfy-mixed-native/native-recovery-finish/real-mixed-result.json` |
| `test-agent-programmatic-delivery-evidence.mjs` | `G:/Project/momo-wt/stk2-d/work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-bounded-layout-native-stopped-final.json` |
| `test-agent-replacement-source-paths.mjs` | `G:/Project/momo-wt/stk2-d/work/agent-runs/20261026-unbounded-p0p1/kimi-output-identity/review-fixtures/26_bput-e2.png` |
| `test-agent-run-feed-delivery-view.mjs` | `G:/Project/momo-wt/stk2-d/work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-bounded-layout-native-stopped-final.json` |
| `test-agent-script-default-review-resume.mjs` | `G:/Project/momo-wt/stk2-d/work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/run-default-review-false-failure.json` |
| `test-agent-script-narrative-review.mjs` | `G:/Project/momo-wt/stk2-d/work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/run-native-script-recheck-rejected.json` |
| `test-agent-semantic-canvas-sections.mjs` | `G:/Project/momo-wt/stk2-d/work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-note-v13-structured-review-settled.json` |
| `test-agent-semantic-work-sections.mjs` | `G:/Project/momo-wt/stk2-d/work/agent-runs/20261102-m1-resume/fixtures/m1-native-state.json` |
| `test-agent-text-feedback-scope.mjs` | `G:/Project/momo-wt/stk2-d/work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-note-v13-structured-review-settled.json` |
| `test-agent-text-review-upstream.mjs` | `G:/Project/momo-wt/stk2-d/work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-note-two-reviews-failed.json` |
| `test-agent-text-only-task-scope.mjs` | `G:/Project/momo-wt/stk2-d/work/agent-runs/20261017-ollama-recovery/goal-original-selected-image.txt` |
| `test-codex-strict-adapter.mjs` | `G:/Project/momo-wt/stk2-d/work/agent-runs/20261103-codex-runtime/fixtures/codex-run-unlanded-append.json` |
| `test-p13-integration-runtime.mjs` | `G:/Project/momo-wt/stk2-d/work/build-cache/parts-fixtures/real-20261106/job.fixture.json` |
| `test-vector-parts-vision-runtime.mjs` | `G:/Project/momo-wt/stk2-d/work/build-cache/parts-fixtures/autumn-poster-screenshot.png` |
| `test-agent-conversation-media-recovery.mjs` | `G:/Project/momo-wt/stk2-d/work/agent-runs/20261018-v2-open-source/video-duration-fixture.mjs` |

JSON证据受项目既有 .gitignore 的 docs/qa/**/*.json 规则忽略，已实际写在本目录，合入时需随README单独复制或按主仓流程强制收录；未改忽略规则。

主仓还需按真实账号授权范围重跑一次8图并行与两轮交付，观察等待与收图手感。本轮未发真实付费请求。界面无变化：这是后台重复计算/保存策略修复；原进度和入口沿用，使用说明补充等待期间操作及保存行为，因此没有三主题/窄窗视觉改动截图。

Windows进程清单查询被拒；没有换命令绕过，也没有声称完成全机进程清查。已观察所有自建测试命令退出，浏览器/Vite由各测试finally关闭，未强杀MOMO或用户进程。

清理说明：自动审批审查拒绝删除本轮 regression/dist（blocked by policy），未换工具或命令绕过；构建产物和G盘测试日志保留，原共享依赖和提供的夹具未清理。
