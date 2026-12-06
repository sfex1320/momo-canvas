# stk3-n1：生图参数与明确拒绝

基线：`b51140fa`。仅本工作区，无真实网络/付费生成、不改 Rust、不提交或推送。

## 执行计划

- [x] 用录制传输复现 GPT Image JSON / FormData 发送 negative / seed；在 `modelMeta.ts` 提供纯能力判断，执行前合并反向提示词、移除不支持的种子，节点保留原值；参数浮层同步灰显与解释，结果沿用已有说明回调。
- [x] 排查视频适配器，只对已有证据的不接受参数路线作处理，保留其他协议。
- [x] 在同步响应边界保存明确拒绝证据，沿 runner、逐请求账本和调度器传递为 failed；保留网络、超时、5xx、特殊 4xx、成功响应后解析失败及异步任务的 unknown，沿用原有限返工与预算上限。
- [x] 新增两个回归测试，先红后绿；串行跑相关测试、三主题和窄窗口截图、tsc、构建，最后一次 bundle-check；保存各项退出码及未验证范围。

规划处理选择执行前归一化：统一入口同时覆盖初始计划、总控追加任务和普通画布；不丢掉已有 negative，不增加规划请求，也不修改并行任务负责的规划段。

## 实现与验证

参数和拒绝分类均先运行失败测试，再实施修复。未修改 assistantPreset.ts、agentEngine.ts、runtime.ts、bridge.ts 的质量报告段，以及任何 Rust 文件。

- 能力单一来源：modelMeta.imageNegativeSupport / imageSeedSupport；JSON、FormData、Codex 及界面共用。Grsai 先由 grsaiGptRoute 转为实际协议。其他 OpenAI 兼容模型、自定义中转站保持原字段。
- 反向内容在本次请求副本中按中英文合并为末行，节点已有值不变；种子不支持时省略，resultDiagnostics.notice 沿 onResultNotice 记录处理说明。浮层使用既有 gp-foot 灰字和禁用样式。
- imageRequestOutcome 只在初始生图 POST 的非成功响应构造原始 Error 证据。仅 400/401/403/404/413/415/422、JSON error 对象含非空 message，且 body/error 均没有任务身份或结果，才允许明确未受理。HTML、空体、未知响应形状保守保持 unknown。
- Error 证据用私有 WeakMap 绑定原始对象，runner 仅内存传递到 bridge/scheduler，不把对象写入节点或持久账本。dispatch、子账本、整步调度分别检查；所有已派发子请求都明确失败才允许沿原 maxRetries 返工。混合成功/失败不重做整批。
- 预算与调用计数保持原预留，不因拒绝而退回；这不是对实际服务商扣费的断言。已知失败会进入原有限路径；unknown 保持禁止重发。retry.ts 的现有 singleSubmit 分支已直接透传错误，不需改变重试参数。
- 展示保留具体中文首句，优先于后文“结果未知”“内容审核”等泛匹配；完整服务端 param/code/message 仍留在详细原因。

### 视频审计依据

仅审代码，不新增或删除视频协议字段：OpenAI/Sora（services/videoGen.ts 的 buildOpenAiVideoBody）、智谱、硅基路径均没有发送 negative/seed；Ark/Seedance 仅映射 seed，Wan 映射 parameters.seed，Google 映射 parameters.negativePrompt（services/videoAdapters.ts）。自定义视频变量没有自动注入这两项。没有发现本任务所述的未知字段透传，因此按“只改有证据会拒绝的”保持视频实现。

依据为现有 VideoGenReq 对 seed/negative 的用途注释、videoGenBodies.test.ts、以及 docs/历史方案/MOMO导演台3.3-双通道生成体系与Skill编排补全方案.md 关于逐家适配的合同。未以接口真实联调或完整能力表自居。

### 既有测试桩更新理由

以下四项的业务断言与标准全部保留，仅使假传输符合新的证据合同：

- test-agent-multi-chain.mjs：同步400通过真实 helper 创建 Error，dispatch.fail 与 runner 返回同一对象。
- test-agent-paid-budget.mjs：拒绝分支模拟传输抛错与宿主捕获，将同一原 Error 返回 scheduler，原 unknown/坏输出分支不变。
- test-agent-paid-enhance-chain.mjs：用同步结构化400替代字符串与 providerTaskFailed 自报标记，runner 透传同一错误。
- test-agent-paid-edits.mjs：浏览器假传输调用真实 helper 并传递同一 Error。

没有放宽既有断言。新增 UI 检查补灰显、值保留、切换模型恢复编辑及三主题/窄窗口；截图为隔离浏览器，不冒充原生桌面验收。

### 已完成的针对性验证

- test-image-param-support.mjs：RED exit 1（确实发送 negative_prompt/seed，未合并意图）；GREEN exit 0，5组覆盖各GPT别名与双路径、语言、其他模型、Grsai、Codex及结果说明。
- test-agent-definite-rejection.mjs：初轮RED exit 1；补安全边界RED exit 1（25通过/3失败），修复后GREEN exit 0（28通过）。新增真实总控与实际HTTP矩阵后30组全部通过（最终代码定点复跑exit 0），见下表。
- test-g26-gen-ui.mjs：exit 0，15组通过、18截图；param-support-{light,dark,black,narrow}.png 可直接查看。
- node node_modules/typescript/bin/tsc --noEmit：exit 0。
- npm run build -- --configLoader runner --outDir work/build-cache/stk3-n1/dist：exit 0；Vite 31.59秒，保留既有大分块提醒。

相关回归与15项定点复跑已结束，完整结果见下表。最终代码再次构建 exit 0（包含最新 tsc，Vite 20.95秒）；最终唯一一次 bundle-check exit 0：77项静态打包通过、0失败、14项静态方式不支持，其中11项仅覆盖部分动态入口；耗时71.5秒。静态预检不等于这14项业务通过，详情见 bundle-check.json。


### 最终逻辑验证清单

首轮相关驱动实际执行91项测试，另有tsc/build两项；耗时315.5秒，初次60项测试通过、31项失败。四处修正后15项定点补跑全部exit 0。合并证据：64项测试通过，27项因本工作区缺夹具未通过；不把这些当作通过或预期失败。详见 verification.json 和 logs/。

| 测试 | 初次退出码 | 最后退出码 | 说明 |
| --- | ---: | ---: | --- |
| test-agent-asset-handle-recovery.mjs | 1 | 1 | 缺夹具：`work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-disposition-tools-first.json` |
| test-agent-call-limit-raise.mjs | 0 | 0 | 通过 |
| test-agent-definite-rejection.mjs | 0 | 0 | 定点复跑通过 |
| test-agent-derived-models.mjs | 0 | 0 | 通过 |
| test-agent-goal-answer-scope.mjs | 1 | 1 | 缺夹具：`work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run3-after-answers.json` |
| test-agent-goal-append-scope.mjs | 1 | 1 | 缺夹具：`work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/semantic-layout-native-source-before-tools.json` |
| test-agent-goal-asset-handle-observation.mjs | 0 | 0 | 通过 |
| test-agent-goal-board-criteria.mjs | 1 | 1 | 缺夹具：`work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run5-board-criterion.json` |
| test-agent-goal-catalog-scope.mjs | 0 | 0 | 通过 |
| test-agent-goal-complete-race.mjs | 1 | 1 | 缺夹具：`work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run8-complete-race.json` |
| test-agent-goal-context-budget.mjs | 0 | 0 | 通过 |
| test-agent-goal-context-continuation.mjs | 0 | 0 | 通过 |
| test-agent-goal-context-resume.mjs | 0 | 0 | 通过 |
| test-agent-goal-context-size.mjs | 0 | 0 | 通过 |
| test-agent-goal-correction-segment.mjs | 1 | 1 | 缺夹具：`work/agent-runs/20261102-m1-resume/fixtures/m1-correction-limit-20261103.json` |
| test-agent-goal-decision-abandon.mjs | 1 | 1 | 缺夹具：`work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run8-decision-cancel.json` |
| test-agent-goal-decision-correction.mjs | 0 | 0 | 通过 |
| test-agent-goal-decision-schema.mjs | 0 | 0 | 通过 |
| test-agent-goal-delivery-finalization.mjs | 1 | 1 | 缺夹具：`work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-bounded-layout-native-stopped-final.json` |
| test-agent-goal-delivery.mjs | 0 | 0 | 通过 |
| test-agent-goal-evidence-facts.mjs | 1 | 1 | 缺夹具：`work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run5-final.json` |
| test-agent-goal-evidence-guard-diag.mjs | 0 | 0 | 通过 |
| test-agent-goal-integration.mjs | 0 | 0 | 通过 |
| test-agent-goal-known-decision-recovery.mjs | 1 | 1 | 缺夹具：`work/agent-runs/20261027-autonomy-native-acceptance/native-7-durable-run.json` |
| test-agent-goal-known-stop-resume.mjs | 0 | 0 | 定点复跑通过 |
| test-agent-goal-layout-coverage.mjs | 0 | 0 | 通过 |
| test-agent-goal-layout-source-scope.mjs | 1 | 1 | 缺夹具：`work/agent-runs/20261027-autonomy-native-acceptance/run-boot8-rework-result.json` |
| test-agent-goal-lifecycle-host.mjs | 0 | 0 | 通过 |
| test-agent-goal-media-evidence.mjs | 1 | 1 | 缺夹具：`work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run5-evidence.json` |
| test-agent-goal-model-context.mjs | 0 | 0 | 通过 |
| test-agent-goal-observation-dispatch.mjs | 1 | 1 | 缺夹具：`work/agent-runs/20261102-m1-resume/fixtures/m1-arrange-unknown-20261103.json` |
| test-agent-goal-preflight.mjs | 1 | 1 | 缺夹具：`work/agent-runs/20261027-autonomy-native-acceptance/preflight-scope.json` |
| test-agent-goal-process-facts.mjs | 1 | 1 | 缺夹具：`work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run8-process.json` |
| test-agent-goal-production-loop.mjs | 0 | 0 | 定点复跑通过 |
| test-agent-goal-prompt-preservation.mjs | 0 | 0 | 通过 |
| test-agent-goal-quality-upstream.mjs | 1 | 1 | 缺夹具：`work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run4-unverified.json` |
| test-agent-goal-quality.mjs | 0 | 0 | 定点复跑通过 |
| test-agent-goal-read-receipt.mjs | 1 | 1 | 缺夹具：`work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run5-paused.json` |
| test-agent-goal-recovery.mjs | 0 | 0 | 通过 |
| test-agent-goal-review-facts.mjs | 1 | 1 | 缺夹具：`work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run7-review.json` |
| test-agent-goal-review-scope.mjs | 1 | 1 | 缺夹具：`work/agent-runs/20261102-m1-resume/fixtures/m1-stopped-20261103.json` |
| test-agent-goal-rework-eligibility.mjs | 1 | 1 | 缺夹具：`work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/run-bad-blocked-rework.json` |
| test-agent-goal-shared-budget.mjs | 0 | 0 | 通过 |
| test-agent-goal-stop-reason.mjs | 0 | 0 | 通过 |
| test-agent-goal-supervisor.mjs | 0 | 0 | 定点复跑通过 |
| test-agent-goal-text-row-role.mjs | 1 | 1 | 缺夹具：`work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run8-text-rows.json` |
| test-agent-goal-tool-validate-preflight.mjs | 1 | 1 | 缺夹具：`work/agent-runs/20261102-m1-resume/fixtures/m1-arrange-unknown-20261103.json` |
| test-agent-image-request-dispatch.mjs | 1 | 0 | 定点复跑通过 |
| test-agent-image-request-ledger.mjs | 0 | 0 | 通过 |
| test-agent-image-request-persistence.mjs | 0 | 0 | 通过 |
| test-agent-manual-preserved-output.mjs | 1 | 1 | 缺夹具：`work/agent-runs/20261025-gallery-pair-native/tail-recovery/initial-read.json` |
| test-agent-multi-chain.mjs | 0 | 0 | 定点复跑通过 |
| test-agent-multi-runtime.mjs | 0 | 0 | 通过 |
| test-agent-paid-budget.mjs | 0 | 0 | 定点复跑通过 |
| test-agent-paid-edits.mjs | 1 | 0 | 定点复跑通过 |
| test-agent-paid-enhance-chain.mjs | 1 | 0 | 定点复跑通过 |
| test-agent-paid-lighting-chain.mjs | 0 | 0 | 定点复跑通过 |
| test-agent-paid-region-ledger.mjs | 0 | 0 | 通过 |
| test-agent-paid-region-scheduler.mjs | 0 | 0 | 定点复跑通过 |
| test-agent-planning-rejection.mjs | 0 | 0 | 通过 |
| test-agent-planning-timeout.mjs | 0 | 0 | 通过 |
| test-agent-produced-group-video-frames.mjs | 0 | 0 | 通过 |
| test-agent-programmatic-delivery-evidence.mjs | 1 | 1 | 缺夹具：`work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-bounded-layout-native-stopped-final.json` |
| test-agent-task-display-title.mjs | 0 | 0 | 通过 |
| test-agent-user-status.mjs | 0 | 0 | 定点复跑通过 |
| test-apimart-frame-upload-lifecycle.mjs | 0 | 0 | 通过 |
| test-board-agent-cold-storage-ui.mjs | 0 | 0 | 通过 |
| test-canvas-task-runner.mjs | 0 | 0 | 通过 |
| test-codex-credits-precheck.mjs | 0 | 0 | 通过 |
| test-comfy-execution.mjs | 0 | 0 | 通过 |
| test-comfy-input-map.mjs | 0 | 0 | 通过 |
| test-director-apimart-frame-lifecycle.mjs | 0 | 0 | 通过 |
| test-gpt-image-26-assets.mjs | 0 | 0 | 通过 |
| test-gpt-image-26-inputs.mjs | 0 | 0 | 通过 |
| test-gpt-image-26-markup.mjs | 1 | 1 | 缺夹具：`work/build-cache/g26-fixtures/g26-transparent.png` |
| test-gpt-image-26-runner.mjs | 0 | 0 | 通过 |
| test-gpt-image-26-vector-inputs.mjs | 0 | 0 | 通过 |
| test-gpt-image-26-vision.mjs | 0 | 0 | 通过 |
| test-gpt-image-26.mjs | 1 | 0 | 定点复跑通过 |
| test-image-gen-diagnostics.mjs | 0 | 0 | 通过 |
| test-image-param-support.mjs | 0 | 0 | 定点复跑通过 |
| test-image-request-compat.mjs | 0 | 0 | 通过 |
| test-p13-integ-driver.mjs | 0 | 0 | 通过 |
| test-p13-integration-runtime.mjs | 1 | 1 | 缺夹具：`work/build-cache/parts-fixtures/real-20261106/job.fixture.json` |
| test-parts-vector-runner-runtime.mjs | 0 | 0 | 通过 |
| test-run-chips-runtime.mjs | 0 | 0 | 通过 |
| test-run-flow-outcome.mjs | 0 | 0 | 通过 |
| test-run-task-coverage.mjs | 0 | 0 | 通过 |
| test-scene-runner.mjs | 0 | 0 | 通过 |
| test-vector-parts-vision-runtime.mjs | 1 | 1 | 缺夹具：`work/build-cache/parts-fixtures/autumn-poster-screenshot.png` |
| test-vector-structure-optimize.mjs | 0 | 0 | 通过 |

### 需要主仓补跑

以下27项保留失败，不造夹具、不降低标准、不改 p18-integ-outside.json：

- test-agent-asset-handle-recovery.mjs：`work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-disposition-tools-first.json`。
- test-agent-goal-answer-scope.mjs：`work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run3-after-answers.json`。
- test-agent-goal-append-scope.mjs：`work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/semantic-layout-native-source-before-tools.json`。
- test-agent-goal-board-criteria.mjs：`work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run5-board-criterion.json`。
- test-agent-goal-complete-race.mjs：`work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run8-complete-race.json`。
- test-agent-goal-correction-segment.mjs：`work/agent-runs/20261102-m1-resume/fixtures/m1-correction-limit-20261103.json`。
- test-agent-goal-decision-abandon.mjs：`work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run8-decision-cancel.json`。
- test-agent-goal-delivery-finalization.mjs：`work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-bounded-layout-native-stopped-final.json`。
- test-agent-goal-evidence-facts.mjs：`work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run5-final.json`。
- test-agent-goal-known-decision-recovery.mjs：`work/agent-runs/20261027-autonomy-native-acceptance/native-7-durable-run.json`。
- test-agent-goal-layout-source-scope.mjs：`work/agent-runs/20261027-autonomy-native-acceptance/run-boot8-rework-result.json`。
- test-agent-goal-media-evidence.mjs：`work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run5-evidence.json`。
- test-agent-goal-observation-dispatch.mjs：`work/agent-runs/20261102-m1-resume/fixtures/m1-arrange-unknown-20261103.json`。
- test-agent-goal-preflight.mjs：`work/agent-runs/20261027-autonomy-native-acceptance/preflight-scope.json`。
- test-agent-goal-process-facts.mjs：`work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run8-process.json`。
- test-agent-goal-quality-upstream.mjs：`work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run4-unverified.json`。
- test-agent-goal-read-receipt.mjs：`work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run5-paused.json`。
- test-agent-goal-review-facts.mjs：`work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run7-review.json`。
- test-agent-goal-review-scope.mjs：`work/agent-runs/20261102-m1-resume/fixtures/m1-stopped-20261103.json`。
- test-agent-goal-rework-eligibility.mjs：`work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/run-bad-blocked-rework.json`。
- test-agent-goal-text-row-role.mjs：`work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run8-text-rows.json`。
- test-agent-goal-tool-validate-preflight.mjs：`work/agent-runs/20261102-m1-resume/fixtures/m1-arrange-unknown-20261103.json`。
- test-agent-manual-preserved-output.mjs：`work/agent-runs/20261025-gallery-pair-native/tail-recovery/initial-read.json`。
- test-agent-programmatic-delivery-evidence.mjs：`work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-bounded-layout-native-stopped-final.json`。
- test-gpt-image-26-markup.mjs：`work/build-cache/g26-fixtures/g26-transparent.png`。
- test-p13-integration-runtime.mjs：`work/build-cache/parts-fixtures/real-20261106/job.fixture.json`。
- test-vector-parts-vision-runtime.mjs：`work/build-cache/parts-fixtures/autumn-poster-screenshot.png`。

主仓补齐上述原始夹具后复跑相应测试，并按合并门禁跑整套回归。本工作区未做真实网络、付费模型、GPU/ComfyUI/OCR或原生桌面验收。

### 后续修正与断言依据

- test-gpt-image-26.mjs 原逐字节快照包含 GPT Image 的 seed/negative_prompt，正是本轮明确修复的非法请求。现在只对 GPT 这两项按新合同独立推导预期：移除字段、负向意图并入提示词；其余完整JSON/全部FormData字段及文件仍逐字节比较，不使用生产归一化函数生成预期。其他型号仍直接等于旧快照。
- test-agent-image-request-dispatch.mjs 仅补两项新纯能力的真实重导出，并透传原Error，不改变业务断言。
- test-agent-paid-edits.mjs 的独立namespace通过专用别名解析真实helper，避免把模块路径当外部依赖；没有伪造WeakMap身份。
- test-agent-paid-enhance-chain.mjs 的既有 bad-count 红用例暴露：所有原图已收齐后的确定性数量门禁不应降成传输未知。bridge/scheduler 保留付费派生原有 contentRejected 分类，scheduler 必须核实全部子回执done；这条既有路径禁止自动重试，子请求不标未受理、不退费用。下载/解析失败没有该确定性标记，仍保持unknown。原断言未改，补跑exit 0。

### 修改文件

- `docs/使用说明/GPT Image 2.6.md`
- `scripts/test-agent-definite-rejection.mjs`
- `scripts/test-agent-image-request-dispatch.mjs`
- `scripts/test-agent-multi-chain.mjs`
- `scripts/test-agent-paid-budget.mjs`
- `scripts/test-agent-paid-edits.mjs`
- `scripts/test-agent-paid-enhance-chain.mjs`
- `scripts/test-g26-gen-ui.mjs`
- `scripts/test-gpt-image-26.mjs`
- `scripts/test-image-param-support.mjs`
- `src/core/agentRuntime/agentUserStatus.ts`
- `src/core/agentRuntime/bridge.ts`
- `src/core/agentRuntime/imageRequestLedger.ts`
- `src/core/agentRuntime/scheduler.ts`
- `src/core/imageRequestOutcome.ts`
- `src/core/modelMeta.ts`
- `src/core/runner.ts`
- `src/core/services/imageGen.ts`
- `src/core/services/imageRequestDispatch.ts`
- `src/core/types.ts`
- `src/modules/canvas/GenConfigPanel.tsx`
- `src/modules/canvas/generationControls.css`
- `docs/qa/stk/stk3-n1/`：本记录、汇总、日志与截图。

### 最终检查与边界

- 最终代码构建（含最新tsc）exit 0，Vite 20.95秒；保留原有大分块提醒。
- 最后唯一一次 --normal --bundle-check exit 0（77通过、0失败、14不支持静态方式、11部分覆盖）。
- git diff --check exit 0；22个修改/新增业务、测试和使用说明文件，另有本证据目录。最终文件SHA256在 verification.json。
- 新增业务函数均为同步纯判断或原异步入口内的处理，无新异步入口；test-run-task-coverage.mjs exit 0，不增空登记。
- QA端口3220–3239无剩余监听；独立浏览器与测试进程均已结束。未启动、强杀或重启用户MOMO。
- 已核读本工作区指令，本轮仅内置Codex子代理；无外部编码服务、无真实模型请求、无提交推送。

### 缓存清理受限

证据已先归档。本轮缓存删除命令被自动执行策略拒绝（仅返回 blocked by policy），因此未执行删除，也没有换命令或工具绕过。保留 `work/build-cache/stk3-n1/` 和旧测试生成的 `work/build-cache/p19-multiint/chain/`；源码、测试、证据完整。首次清理前统计 stk3-n1 缓存约239 MB；node_modules只读链接未动，原始夹具保留。可由主仓负责人后续按既有流程清理。
