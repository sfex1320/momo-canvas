# stk3-v：多步交付完整性与完成核查

基线：`64e1e0e1`。仅当前工作区；不提交、不推送，不改 Rust、`preferences.ts`、`GroupNode.tsx`，`plan.ts` 全文件未改。规划规则从现有 `assertAgentStoryboardPlan` 委托至文字成品校验，仍走原纠正回路。所有编译、临时与浏览器缓存均在本工作区 G 盘目录。

## 结果与前后回放

使用本机 `work/build-cache/stk-fixtures/multistep-story-run.json` 只读离线回放，原始记录与图片不入库。没有真实模型、付费生成、ComfyUI、OCR、显卡或 AppData 访问；模型回包与媒体字节端口为明确的隔离边界，不代表新增真实视觉验收。

|检查|修复前|修复后|
|---|---|---|
|三句话故事|静态原话及插图描述被误算成品|缺成品进入原规划纠正；新增实际故事并接到下游后通过；总控覆盖与候选清单同样拒绝假覆盖|
|五任务短名|提示词／故事／插图／正文／插图|原话／画面描述 1／插图 1／画面描述 2／插图 2，成果卡同名，长目标保留在详细记录|
|溪流画面描述|低档画质混入生图正文|严格执行仅清洗提交副本，剥除短语另记元数据，画布原文保持；普通画布与图片编辑不改|
|跨图核查|每次只有一张，第二张无法观察|同一交付范围的图片按稳定顺序全部入核查，逐项要求仍限定各自任务范围|
|参数|模型根据外观猜低档画质|由当前采用成果及对应成功请求的发送账本核对画质、模型、尺寸和张数；尺寸还核对真实解码像素，节点值只说明意图|
|来源及复用|旧上下文未包含相关成果与参数|审核键升级为上下文 4，绑定全部相关来源、上游、文件哈希和参数；请求前、保存中、最终交付均检查变化|
|证据归属|加入相关图可能仅引用另一图|每项内容判断必须引用其范围中的全部实际图片，不能以另一图替当前图出具通过报告|
|停止文案|内部英文标记及长诊断|说明已完成成果、未确认事项及采用/调整方式；纯审美未核实保留 advisory 与原状态，不阻断客观交付|

红测证据在 `replay/`：首轮文字 7/11、媒体 2/7、交付 0/6；逐个补充的范围、来源、尺寸、命名伪装和文案边界均先记录失败。最终文字 18/18、媒体 7/7、交付 13/13；普通话展示 68 项通过。没有降低质量阈值，没有按样本 ID 特判。

## 变更文件

- `docs/使用说明/MOMO自主创作-长任务继续.md`
- `scripts/test-agent-canvas-clean-ui.mjs`
- `scripts/test-agent-goal-decision-abandon.mjs`
- `scripts/test-agent-goal-read-receipt.mjs`
- `scripts/test-agent-goal-review-facts.mjs`
- `scripts/test-agent-storyboard-planning.mjs`
- `src/core/agentRuntime/agentUserStatus.ts`
- `src/core/agentRuntime/content.ts`
- `src/core/agentRuntime/goalDeliveryEvidence.ts`
- `src/core/agentRuntime/goalLifecycleHost.ts`
- `src/core/agentRuntime/goalPlan.ts`
- `src/core/agentRuntime/goalQuality.ts`
- `src/core/agentRuntime/goalSupervisor.ts`
- `src/core/agentRuntime/mediaPromptExecution.ts`
- `src/core/agentRuntime/mediaText.ts`
- `src/core/agentRuntime/runtime.ts`
- `src/core/agentRuntime/storyboardPlanning.ts`
- `src/core/agentRuntime/taskDisplayTitle.ts`
- `src/core/aiWire.ts`
- `src/core/mediaPromptRules.ts`
- `src/modules/agent/agentRunPresentation.ts`
- `scripts/test-agent-goal-multistep-delivery.mjs`
- `scripts/test-agent-media-parameters.mjs`
- `scripts/test-agent-text-deliverables.mjs`
- `src/core/agentRuntime/goalMediaParameters.ts`
- `src/core/agentRuntime/textDeliverables.ts`

本目录还包含 README、轻量汇总、原检查日志与截图；`summary.json` 提供逐项退出码及缺夹具路径。

## 验收与退出码

- 相关回归驱动均带 `--normal`；一次只开一个驱动，最终修复轮限制为 2 路／1 浏览器，端口 3300–3319。
- 第一轮相关验收 20 项通过、18 项失败，其中 15 项为缺历史夹具；其余 3 项已修复并复验通过。
- 修复轮：12 项相关脚本 + tsc + Vite 构建，14/14 通过，退出码 0，见 `repair-results.json`。
- 最后文案微调后的定点复验：交付回放、`test-agent-user-status.mjs`、`test-agent-canvas-clean-ui.mjs`，退出码均为 0。
- `node scripts/test-run-task-coverage.mjs`：退出码 0；2113 个异步入口、271 个长任务标记、36 个 beginTask、8 类重开映射。没有新异步入口，登记表无需改变。
- 指定 `npm run build -- --configLoader runner --outDir work/build-cache/stk3-v/dist`：退出码 0，包含 tsc；保留既有 Vite chunk 警告。
- 唯一一次全项目 `node scripts/run-p13-integ.mjs --normal --bundle-check`：退出码 1；614 通过、3 失败、196 不支持静态还原、99 部分覆盖。只运行了一次；静态预检不等于运行断言。3 项失败为基线测试桩缺导出，见下文。
- UI：真实画布与任务卡组件，3 主题与 390px 窄窗，10 张截图，浏览器异常和外网请求均为 0。占位图清楚标注“离线测试插图”。`ui/` 已归档最终截图，未接管用户桌面。

## 已修改的既有断言或夹具

1. `test-agent-storyboard-planning.mjs`：独立图片正例改为先实际读取故事正文，再让第二张同时接正文与前图参考；保持两个独立 imageGen、依赖及图片数量断言。只测试 count=2 的用例将原话收窄为纯图片请求，不再漏掉其故事成品要求。这是修正无效输入，未放宽断言。
2. `test-agent-goal-review-facts.mjs`：审核上下文版本断言 3 → 4，与新增相关图片、参数事实和任务范围一致；历史保留、幂等、数量真源断言不变。本机缺历史夹具，主仓仍须运行。
3. `test-agent-goal-decision-abandon.mjs`、`test-agent-goal-read-receipt.mjs`：白名单增加真实纯模块 textDeliverables/capabilityDemand；执行边界仍抛错，业务断言不变。本机缺历史夹具，主仓仍须运行。
4. `test-agent-canvas-clean-ui.mjs`：保留原截图与断言，新增真实旧停止原因的普通话检查及三主题截图，未移除或放宽原断言。
5. 新增文字测试的增量正例改用已修正的依赖图，证明复用历史故事无需重复生成；同时新增坏依赖图必须拒绝的反例。

## 需要 Claude 在主仓补跑的历史夹具项

以下测试实际以 1 结束，原因均为夹具不存在；没有伪造夹具或写入预期失败登记。

|测试|缺少的相对路径|
|---|---|
|`test-agent-content-contracts.mjs`|`work/agent-runs/20261017-ollama-recovery/goal-original-selected-image.txt`|
|`test-agent-goal-board-criteria.mjs`|`work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run5-board-criterion.json`|
|`test-agent-goal-complete-race.mjs`|`work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run8-complete-race.json`|
|`test-agent-goal-decision-abandon.mjs`|`work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run8-decision-cancel.json`|
|`test-agent-goal-evidence-facts.mjs`|`work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run5-final.json`|
|`test-agent-goal-media-evidence.mjs`|`work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run5-evidence.json`|
|`test-agent-goal-process-facts.mjs`|`work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run8-process.json`|
|`test-agent-goal-quality-upstream.mjs`|`work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run4-unverified.json`|
|`test-agent-goal-read-receipt.mjs`|`work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run5-paused.json`|
|`test-agent-goal-review-facts.mjs`|`work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run7-review.json`|
|`test-agent-goal-review-scope.mjs`|`work/agent-runs/20261102-m1-resume/fixtures/m1-stopped-20261103.json`|
|`test-agent-goal-text-row-role.mjs`|`work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run8-text-rows.json`|
|`test-agent-programmatic-delivery-evidence.mjs`|`work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-bounded-layout-native-stopped-final.json`|
|`test-agent-run-feed-delivery-view.mjs`|`work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-bounded-layout-native-stopped-final.json`|
|`test-agent-text-feedback-scope.mjs`|`work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-note-v13-structured-review-settled.json`|

此外，真实 Codex 会员规划 + GPT Image 2.6 生成没有重跑；需要由主仓按原授权做一次真实端到端验证，确认模型遵循新增规则。

## 测试检索与选择

使用等价于用户 grep 的命令：`rg -l -g test-agent-*.mjs "goalSupervisor|agentUserStatus|taskDisplayTitle|mediaText|coverage" scripts`。按完成、覆盖、状态、命名、媒体与调用链选择执行，包含全部指定测试。完整匹配清单如下：

```text
scripts/test-agent-append-landing-consistency.mjs
scripts/test-agent-append-landing-ready-entry.mjs
scripts/test-agent-arrange-precondition.mjs
scripts/test-agent-asset-handle-recovery.mjs
scripts/test-agent-call-limit-raise.mjs
scripts/test-agent-canvas-clean-ui.mjs
scripts/test-agent-canvas-clean.mjs
scripts/test-agent-capability-coverage.mjs
scripts/test-agent-comfy-availability-guard.mjs
scripts/test-agent-consistency-prompts.mjs
scripts/test-agent-conversation-attachments.mjs
scripts/test-agent-conversation-film-post.mjs
scripts/test-agent-ctx-read-tool.mjs
scripts/test-agent-ctx-replay.mjs
scripts/test-agent-definite-rejection.mjs
scripts/test-agent-derived-evidence.mjs
scripts/test-agent-derived-grid-context.mjs
scripts/test-agent-derived-local-chain-cutout-hybrid.mjs
scripts/test-agent-derived-local-chain-video.mjs
scripts/test-agent-derived-local-chain.mjs
scripts/test-agent-derived-manual-media.mjs
scripts/test-agent-derived-sections.mjs
scripts/test-agent-design-delivery-lifecycle.mjs
scripts/test-agent-explanation-contract.mjs
scripts/test-agent-explanation-review-schema-integration.mjs
scripts/test-agent-feed-codex-recovery.mjs
scripts/test-agent-feed-known-preflight.mjs
scripts/test-agent-feed-stop-during-continue.mjs
scripts/test-agent-film-post-audio-confirmation.mjs
scripts/test-agent-goal-answer-scope.mjs
scripts/test-agent-goal-append-scope.mjs
scripts/test-agent-goal-asset-handle-observation.mjs
scripts/test-agent-goal-board-criteria.mjs
scripts/test-agent-goal-catalog-scope.mjs
scripts/test-agent-goal-complete-race.mjs
scripts/test-agent-goal-context-budget.mjs
scripts/test-agent-goal-context-continuation.mjs
scripts/test-agent-goal-context-resume.mjs
scripts/test-agent-goal-context-size.mjs
scripts/test-agent-goal-correction-segment.mjs
scripts/test-agent-goal-decision-abandon.mjs
scripts/test-agent-goal-decision-correction.mjs
scripts/test-agent-goal-decision-schema.mjs
scripts/test-agent-goal-delivery-finalization.mjs
scripts/test-agent-goal-evidence-facts.mjs
scripts/test-agent-goal-evidence-guard-diag.mjs
scripts/test-agent-goal-integration.mjs
scripts/test-agent-goal-known-decision-recovery.mjs
scripts/test-agent-goal-known-stop-resume.mjs
scripts/test-agent-goal-layout-coverage.mjs
scripts/test-agent-goal-layout-source-scope.mjs
scripts/test-agent-goal-lifecycle-host.mjs
scripts/test-agent-goal-local-model-scope.mjs
scripts/test-agent-goal-media-evidence.mjs
scripts/test-agent-goal-model-context.mjs
scripts/test-agent-goal-multistep-delivery.mjs
scripts/test-agent-goal-observation-dispatch.mjs
scripts/test-agent-goal-preflight.mjs
scripts/test-agent-goal-process-facts.mjs
scripts/test-agent-goal-production-loop.mjs
scripts/test-agent-goal-prompt-preservation.mjs
scripts/test-agent-goal-read-receipt.mjs
scripts/test-agent-goal-review-facts.mjs
scripts/test-agent-goal-review-scope.mjs
scripts/test-agent-goal-rework-eligibility.mjs
scripts/test-agent-goal-shared-budget.mjs
scripts/test-agent-goal-stop-reason.mjs
scripts/test-agent-goal-supervisor.mjs
scripts/test-agent-goal-text-row-role.mjs
scripts/test-agent-goal-tool-validate-preflight.mjs
scripts/test-agent-goal-w16f.mjs
scripts/test-agent-goalrun-history.mjs
scripts/test-agent-goalrun-read-tools.mjs
scripts/test-agent-goalrun-replay.mjs
scripts/test-agent-goalrun-ui.mjs
scripts/test-agent-image-edit-rework.mjs
scripts/test-agent-image-output-checks.mjs
scripts/test-agent-image-output-options.mjs
scripts/test-agent-local-execution-scope.mjs
scripts/test-agent-local-scope-models-signature.mjs
scripts/test-agent-local-vision-capabilities.mjs
scripts/test-agent-media-integration.mjs
scripts/test-agent-media-offline-chain.mjs
scripts/test-agent-media-parameters.mjs
scripts/test-agent-media-request-execution.mjs
scripts/test-agent-media-text.mjs
scripts/test-agent-multi-chain.mjs
scripts/test-agent-multi-human.mjs
scripts/test-agent-multi-runtime.mjs
scripts/test-agent-p18-g2.mjs
scripts/test-agent-p19-layout.mjs
scripts/test-agent-p19-uiint.mjs
scripts/test-agent-paid-edits-chain.mjs
scripts/test-agent-paid-enhance-chain.mjs
scripts/test-agent-paid-lighting-chain.mjs
scripts/test-agent-persistent-conversation-continue.mjs
scripts/test-agent-planning-rejection.mjs
scripts/test-agent-planning-timeout-browser.mjs
scripts/test-agent-planning-timeout.mjs
scripts/test-agent-planreq-coverage.mjs
scripts/test-agent-planreq-entry.mjs
scripts/test-agent-planreq-replay.mjs
scripts/test-agent-programmatic-delivery-evidence.mjs
scripts/test-agent-prompt-context-replay.mjs
scripts/test-agent-prompt-hygiene.mjs
scripts/test-agent-quality-record-sections.mjs
scripts/test-agent-read-output-preflight.mjs
scripts/test-agent-recovery-known-terminal.mjs
scripts/test-agent-reused-asset-delivery.mjs
scripts/test-agent-rework-cas.mjs
scripts/test-agent-rework-scope-preservation.mjs
scripts/test-agent-run-feed-delivery-view.mjs
scripts/test-agent-run-main-thread.mjs
scripts/test-agent-run-store-performance.mjs
scripts/test-agent-schema-regex-support.mjs
scripts/test-agent-script-default-review-resume.mjs
scripts/test-agent-script-narrative-review.mjs
scripts/test-agent-sections-quoted-list.mjs
scripts/test-agent-sections-source-priority.mjs
scripts/test-agent-semantic-canvas-sections.mjs
scripts/test-agent-semantic-section-requirements.mjs
scripts/test-agent-semantic-work-sections.mjs
scripts/test-agent-skill-contracts.mjs
scripts/test-agent-task-display-title.mjs
scripts/test-agent-task-disposition.mjs
scripts/test-agent-text-deliverables.mjs
scripts/test-agent-user-status.mjs
scripts/test-agent-workbench-tools.mjs
```

## 清理

最后打包预检结束后已尝试清理本轮构建与临时目录；执行策略在进程启动前返回 `blocked by policy`，未删除任何目录，也未换工具、命令或权限重试。`work/build-cache/stk3-v/{dist,qa-cache,bundle-cache,bundle-final,ui-final}` 等本轮临时目录仍保留，需 Claude 在主仓权限环境按原范围清理；真实夹具、用户 real-multistep.png、共享回归缓存、源码和本目录证据均保留。

## 全项目静态预检的基线阻塞

|测试|具体原因|
|---|---|
|`test-agent-derived-write-guards.mjs`|No matching export in "file-port:pixels" for import "canvasPng"|
|`test-agent-multi-human.mjs`|No matching export in "human-ports:G:\\Project\\momo-wt\\stk3-v\\src\\core\\imagePixels" for import "canvasPng"|
|`test-canvas-task-runtime.mjs`|No matching export in "mock:modelMeta" for import "normalizeGptImageSize"|

对应测试桩、`imageCaptionPixels.ts`、`gridPresets.ts` 与基线 `64e1e0e1` 逐文件内容一致，证据见 `bundle-baseline-source-proof.json`；这里只做源码对照，没有第二轮基线打包。未扩大本任务范围修改这些文件。Claude 合入时请同步处理基线桩并在主仓验收。
本任务相关的规划／文字成品／总控／命名／媒体清洗／用户状态模块的静态预检均通过；不支持静态还原与部分覆盖项不能当作业务通过。
