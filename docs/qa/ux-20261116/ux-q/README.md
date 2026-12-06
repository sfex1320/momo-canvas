# ux-q · 多步 Agent 的媒体禁令

在多步任务中，「不要生成图片」会同时排除生图和直接绘制 SVG。已有成果可以继续导出为分层 PSD，包括用户同时禁止图片、视频和音频生成的情况。首轮规划、总控后续追加、能力详情和执行守卫采用同一规则。

## 原话与结果

下表对比修复前后的执行守卫及实际总控宿主的种类目录。旧首轮规划曾展示完整索引，无观测回调的总控也曾展示完整派生说明。「允」「禁」表示前后相同，带箭头的格子给出旧值和新值。示例使用普通目标和本地放大方式。

| 原话或本轮补答 | 绘制 SVG `svgDraw` | 导出 PSD `psdExport` | 生图 `imageGen` | 生视频 `videoGen` | 本地放大 `enhanceLocal` | 矢量化 `vectorize` | 生音频 `audioGen` | `comfy` |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 写剧本 | 允 | 允 | 允 | 允 | 允 | 允 | 允 | 允 |
| 不要生成图片 | **允 → 禁** | 允 | 禁 | 允 | 允 | 允 | 允 | 禁 |
| 不要生成视频 | 允 | 允 | 允 | 禁 | 允 | 允 | 允 | 禁 |
| 不要生成音频 | 允 | 允 | 允 | 允 | 允 | 允 | 禁 | 允 |
| 不要生成图片。不要生成视频。 | 禁 | **禁 → 允** | 禁 | 禁 | 禁 | 禁 | 允 | 禁 |
| 不要生成图片。不要生成音频。 | **允 → 禁** | 允 | 禁 | 允 | 允 | 允 | 禁 | 禁 |
| 不要生成视频。不要生成音频。 | 允 | 允 | 允 | 禁 | 允 | 允 | 禁 | 禁 |
| 不要生成图片。不要生成视频。不要生成音频。 | 禁 | **禁 → 允** | 禁 | 禁 | 禁 | 禁 | 禁 | 禁 |
| 写剧本，补答「不要生成图片」 | **允 → 禁** | 允 | 禁 | 允 | 允 | 允 | 允 | 禁 |
| 写剧本，补答「不要生成图片或视频」 | 禁 | **禁 → 允** | 禁 | 禁 | 禁 | 禁 | 允 | 禁 |
| 不要生成图片，补答「不要生成视频」 | 禁 | **禁 → 允** | 禁 | 禁 | 禁 | 禁 | 允 | 禁 |
| 写剧本，问题「不要生成图片或视频？」尚未回答 | 允 | 允 | 允 | 允 | 允 | 允 | 允 | 允 |

种类进入目录表示有可用方式。单独禁图时，本地放大和已有图片的几何编辑仍可用。执行若带上 `enhanceLocal.engine=model` 或付费扩图参数，会按实际方式拒绝。单独禁视频时，具备有效纯图片模板证明的本地 Comfy 目标仍可运行其指定模板。本地执行目标另有独立的种类白名单。

## 规则与改动文件

媒体分类的单一来源是 `agentGoalMediaKindAllowed`。它读取派生能力登记表的 `outputKind` 和费用属性，将 `imageGen`、`svgDraw` 列为直接生图。图像、矢量和视频派生受图视频双禁，音频派生受禁音频约束。`other` 输出通过媒体检查，新增同类文件导出时无需登记例外。执行守卫额外核对具体参数及本地模板权限。

| 产品文件 | 本次改动 |
| --- | --- |
| `src/core/agentRuntime/goalMediaScope.ts` | 新增纯媒体判断。沿用原有否定解析，统一提取本地目标原话和真实补答。 |
| `src/core/agentRuntime/goalTaskScope.ts` | 将媒体禁令与已有本地权限及 Comfy 证明相交，按同一谓词筛选派生说明。 |
| `src/core/agentRuntime/goalPlan.ts` | 初始及追加计划按实际参数拦截。冻结媒体交付项也计入真实补答，保留原样复用图片、文件交付和原有的布局冻结规则。 |
| `src/core/agentRuntime/plan.ts` | 建立任务 schema 时筛选种类。首轮和后续计划共用 `agentGoalFutureTaskSchema`，无目标限制的完整 schema 仍含 SVG 和 PSD。 |
| `src/core/agentRuntime/runtime.ts` | 首轮的任务字段、派生索引、可选模型、模型锁和 Comfy 模板跟随目标范围。原生结构化请求沿用同一份受限 schema。 |
| `src/core/agentRuntime/goalSupervisor.ts` | 默认观测直接提供受限派生目录，覆盖未传观测回调的调用方。 |
| `src/core/agentRuntime/goalSupervisorHost.ts` | 宿主传递同一范围，追加 schema、只读能力详情、未来模型和 Comfy 目录均据此产生。 |
| `src/core/agentRuntime/goalModelContext.ts` | 首轮和总控共用未来模型的角色过滤，历史已冻结模型继续可供核对。 |
| `docs/使用说明/MOMO创作助手-使用说明.md` | 在 SVG 绘制和 PSD 导出介绍之间说明多步任务的行为。 |

| 测试文件 | 本次改动 |
| --- | --- |
| `scripts/test-agent-goal-w16f.mjs` | 更新禁令矩阵，遍历完整 schema 的种类，直接对照目录与执行。补查默认总控、历史缺补答列表、付费编辑、Comfy 证明及冻结交付项。 |
| `scripts/test-agent-goal-catalog-scope.mjs` | 更新原话、补答和三禁历史请求的期望，核对实际宿主的追加 schema、能力目录及详情。保留两份原始请求和 63 个模板。 |
| `scripts/test-agent-planning-model-context.mjs` | 从首轮实际规划函数抽取请求构造，逐种类核对字段、索引、模型与模板，覆盖原话、补答及未回答问题。 |
| `scripts/test-agent-derived-grid-context.mjs` | 为实际宿主的观测片段绑定现行范围函数和 schema，保留图像回执与上下文大小检查。 |
| `scripts/test-agent-derived-sections.mjs` | 布局检查读取真实的纯禁令解析，执行和存储端口继续隔离。 |
| `scripts/qa/agent-test-support.mjs` | 为私有 Runtime 片段提供真实的范围、模型角色、派生目录和受限 schema 函数。为两个普通目标专项单独隔离本地模板宿主。 |
| `scripts/test-agent-goal-stop-reason.mjs` | 在普通目标的暂停原因检查中隔离本地模板连接，保留 21 项判断。 |
| `scripts/test-agent-p18-g2.mjs` | 在总控决定测试中隔离本地模板连接，保留全部 40 项断言用例。 |
| `scripts/test-capability-meta.mjs` | 离线宿主使用真实范围判断，复核原有工具目录及系统词预算。 |
| `scripts/test-agent-goalrun-replay.mjs` | 为实际规划循环和布局回放绑定受限 schema、禁令解析及同步基线已有的规划拒绝函数。 |
| `scripts/test-agent-storyboard-planning.mjs` | 在实际首轮 AST 中定位同一份 schema，补齐目标与问题列表。 |
| `scripts/test-agent-planning-output-boundary.mjs` | 给规划回执和纠正循环传入真实受限 schema。 |
| `scripts/test-codex-structured-output.mjs` | 为请求构造片段提供实际使用的 schema，继续逐协议校验发送选项。 |
| `scripts/test-codex-key-order.mjs` | 从生产模块读取计划和追加 schema，继续验证判别键的传输顺序。 |
| `scripts/test-codex-schema-types.mjs` | 从生产模块读取两个 schema，保留类型、枚举及原值回读校验。 |
| `scripts/test-codex-strict-adapter.mjs` | 离线装载现行媒体规则、本地证明及冻结清单。历史回放的缺件见逐项结果。 |

## 兼容与待定

规则用于未来规划、追加和提交前检查。旧运行无需迁移，历史任务、原始请求、冻结模型、已有资产和精确复用记录仍可核对。历史记录缺少问题列表时按零条补答处理。PSD 所需的素材、图层和保存条件仍由导出能力检查。

可由 Claude 另行评估 `videoDub`。它将已有音轨配到现有视频，登记产物为视频。单禁音频时仍允许复用已有音轨，双禁图视频时仍会阻止输出新视频。本次按现行合同处理。

总控决定遭拒时，任务卡可能显示「助手还没有形成可执行的下一步」，底层记录使用通用媒体禁令提示。若要让用户直接看到是 SVG 命中了禁图，可另行把被拒种类带入提示。本次沿用现有界面文案。


离线媒体界面回归保留了三主题和 360px 窄窗截图，记录的是已有媒体界面。[云白](related/observation/test-agent-media-ui/evidence/light.png) · [深空蓝](related/observation/test-agent-media-ui/evidence/dark.png) · [深邃黑](related/observation/test-agent-media-ui/evidence/black.png) · [窄窗](related/observation/test-agent-media-ui/evidence/narrow.png)

## 验收

118 个定向测试脚本中，78 个完整通过。36 个在用例开始前缺少历史夹具，4 个通过部分断言后因缺件停止。这 40 个进程均实际返回 1。逐条命令、缺失路径及日志列在下方。TypeScript、生产构建和主包门通过。

所有命令在此工作区运行。入口显式设置 `TEMP`、`TMP`、`TMPDIR` 为 `work/build-cache/ux-q/tmp` 的绝对路径，QA 使用 2600–2649 端口。构建产物、用例各自的缓存、证据和日志均在 `work/build-cache/ux-q/`。主包门使用同轮构建的 `MOMO_QA_DIST` 与 `MOMO_QA_BUNDLE_REPORT`。验证均使用离线逻辑、真实代码片段或无头浏览器。

按照新预期先在旧守卫上复现。W16f 单禁图时期待 SVG 拒绝，实际放行，退出 1。总控目录在三禁时缺少 PSD，退出 1。单独核对默认总控目录时也复现了禁图后 SVG 仍可见，退出 1。这三处在最终专项中均通过。[原执行守卫](logs/red-w16f.log) · [原宿主目录](logs/red-catalog.log) · [默认目录修复前](logs/red-default-w16f.log)

| 验证命令 | 退出码 | 实测结果 |
| --- | ---: | --- |
| `node scripts/test-agent-goal-w16f.mjs` | 0 | 1,135 项检查通过，网络调用 0。[日志](logs/delivery-w16f.log) |
| `node scripts/test-agent-goal-catalog-scope.mjs` | 0 | 396 项目录、schema 和能力读取检查通过，两份历史请求保持原样。[日志](logs/delivery-catalog.log) |
| `node scripts/test-capability-meta.mjs` | 0 | 63 项通过。含空上下文的系统词 3,911 字符，门槛 3,965，增量 1,146／1,200。[日志](logs/delivery-capability-meta.log) |
| `node scripts/test-run-task-coverage.mjs` | 0 | 2,231 个异步入口、284 个长任务标记／账本及 43 个 beginTask 的归属通过。[日志](logs/delivery-run-task-coverage.log) |
| `npx tsc --noEmit` | 0 | TypeScript 检查通过。[日志](logs/delivery-tsc.log) |
| `node node_modules/vite/bin/vite.js build --config scripts/qa/p18-integ-build.config.mjs --configLoader runner --outDir work/build-cache/ux-q/dist` | 0 | Vite 生产构建生成同轮分块和字节报告。[日志](logs/delivery-production-build.log) · [报告](production-bundle.json) |
| `node scripts/test-p18-w4-bundle.mjs` | 0 | 主包 **1,924,672 字节**，低于 2,000,000 字节门槛 75,328 字节，文件大小和字节归属逐项一致。[日志](logs/delivery-bundle.log) |
| `git diff --check -- <本轮源码、测试与使用说明文件>` | 0 | Git 空白检查通过。[日志](logs/delivery-diff-check.log) |

### 相关脚本的逐项退出码

用 `rg -l 'goalPlan|futureGoalKindAllowed|agentGoalProhibitedKinds|goalSupervisorHost' scripts` 检查了全部脚本。命中的 97 个测试入口全部纳入验收，另追踪了三个 QA 辅助文件的调用方、首轮规划和默认总控的 AST 测试，以及模型范围测试。覆盖清单按命令去重，核心表中已列的脚本单列一次。[机器可读的逐项记录](related/final-results.json)

历史缺件为此工作区既有的验收限制。部分执行的四条分别是交付收尾、总控预检、已有资产交付和 Codex 严格适配器。其余可执行检查均有成功退出记录。以下路径均相对工作区根目录。


| 验证命令 | 退出码 | 结果 | 缺失的历史夹具 | 日志 |
| --- | ---: | --- | --- | --- |
| `node scripts/test-agent-append-landing-consistency.mjs` | 1 | 未执行（夹具缺失） | `work/agent-runs/20261103-codex-runtime/fixtures/codex-run-unlanded-append.json`<br>`work/agent-runs/20261102-m1-resume/fixtures/m1-arrange-unknown-20261103.json` | [输出](related/fixture-probes/test-agent-append-landing-consistency/run.log) |
| `node scripts/test-agent-append-landing-ready-entry.mjs` | 1 | 未执行（夹具缺失） | `work/agent-runs/20261103-codex-runtime/fixtures/codex-run-unlanded-append.json` | [输出](related/fixture-probes/test-agent-append-landing-ready-entry/run.log) |
| `node scripts/test-agent-arrange-precondition.mjs` | 1 | 未执行（夹具缺失） | `work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run6-arrange.json` | [输出](related/fixture-probes/test-agent-arrange-precondition/run.log) |
| `node scripts/test-agent-asset-handle-recovery.mjs` | 1 | 未执行（夹具缺失） | `work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-disposition-tools-first.json`<br>`work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/semantic-layout-native-source-stopped-v15.json`<br>`work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/asset-handle-native-source-attestation.json` | [输出](related/fixture-probes/test-agent-asset-handle-recovery/run.log) |
| `node scripts/test-agent-call-limit-raise.mjs` | 0 | 通过 |  | [输出](related/observation/test-agent-call-limit-raise/run.log) |
| `node scripts/test-agent-canvas-clean-ui.mjs` | 1 | 未执行（夹具缺失） | `work/build-cache/stk-fixtures/multistep-story-run.json` | [输出](related/fixture-probes/test-agent-canvas-clean-ui/run.log) |
| `node scripts/test-agent-comfy-availability-guard.mjs` | 0 | 通过 |  | [输出](related/observation/test-agent-comfy-availability-guard/run.log) |
| `node scripts/test-agent-comfy-mapped-store.mjs` | 0 | 通过 |  | [输出](related/observation/test-agent-comfy-mapped-store/run.log) |
| `node scripts/test-agent-comfy-recovery.mjs` | 0 | 通过 |  | [输出](related/observation/test-agent-comfy-recovery/run.log) |
| `node scripts/test-agent-content-persistence.mjs` | 0 | 通过 |  | [输出](related/observation/test-agent-content-persistence/run.log) |
| `node scripts/test-agent-conversation-attachments.mjs` | 0 | 通过 |  | [输出](related/observation/test-agent-conversation-attachments/run.log) |
| `node scripts/test-agent-conversation-film-post.mjs` | 0 | 通过 |  | [输出](related/observation/test-agent-conversation-film-post/run.log) |
| `node scripts/test-agent-ctx-capabilities.mjs` | 0 | 通过 |  | [输出](related/observation/test-agent-ctx-capabilities/run.log) |
| `node scripts/test-agent-ctx-read-tool.mjs` | 0 | 通过 |  | [输出](related/observation/test-agent-ctx-read-tool/run.log) |
| `node scripts/test-agent-ctx-replay.mjs` | 0 | 通过 |  | [输出](related/observation/test-agent-ctx-replay/run.log) |
| `node scripts/test-agent-definite-rejection.mjs` | 0 | 通过 |  | [输出](related/observation/test-agent-definite-rejection/run.log) |
| `node scripts/test-agent-derived-evidence.mjs` | 0 | 通过 |  | [输出](related/observation/test-agent-derived-evidence/run.log) |
| `node scripts/test-agent-derived-grid-context.mjs` | 0 | 通过 |  | [输出](related/observation/test-agent-derived-grid-context/run.log) |
| `node scripts/test-agent-derived-local-chain-cutout-hybrid.mjs` | 0 | 通过 |  | [输出](related/observation/test-agent-derived-local-chain-cutout-hybrid/run.log) |
| `node scripts/test-agent-derived-local-chain-video.mjs` | 0 | 通过 |  | [输出](related/observation/test-agent-derived-local-chain-video/run.log) |
| `node scripts/test-agent-derived-local-chain.mjs` | 0 | 通过 |  | [输出](related/observation/test-agent-derived-local-chain/run.log) |
| `node scripts/test-agent-derived-manual-media.mjs` | 0 | 通过 |  | [输出](related/observation/test-agent-derived-manual-media/run.log) |
| `node scripts/test-agent-derived-sections.mjs` | 0 | 通过 |  | [输出](related/observation/test-agent-derived-sections/run.log) |
| `node scripts/test-agent-design-delivery-lifecycle.mjs` | 1 | 未执行（夹具缺失） | `work/agent-runs/20261025-design-conversation/variant-native-resumed/normal-reopen-state.json` | [输出](related/fixture-probes/test-agent-design-delivery-lifecycle/run.log) |
| `node scripts/test-agent-feed-codex-recovery.mjs` | 0 | 通过 |  | [输出](related/observation/test-agent-feed-codex-recovery/run.log) |
| `node scripts/test-agent-feed-known-preflight.mjs` | 1 | 未执行（夹具缺失） | `work/agent-runs/20261027-autonomy-native-acceptance/run-boot8-before-continuation.json` | [输出](related/fixture-probes/test-agent-feed-known-preflight/run.log) |
| `node scripts/test-agent-feed-stop-during-continue.mjs` | 0 | 通过 |  | [输出](related/observation/test-agent-feed-stop-during-continue/run.log) |
| `node scripts/test-agent-film-post-audio-confirmation.mjs` | 0 | 通过 |  | [输出](related/observation/test-agent-film-post-audio-confirmation/run.log) |
| `node scripts/test-agent-goal-answer-scope.mjs` | 1 | 未执行（夹具缺失） | `work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run3-after-answers.json` | [输出](related/fixture-probes/test-agent-goal-answer-scope/run.log) |
| `node scripts/test-agent-goal-append-scope.mjs` | 1 | 未执行（夹具缺失） | `work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/semantic-layout-native-source-before-tools.json`<br>`work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-duplicate-append-stopped.json` | [输出](related/fixture-probes/test-agent-goal-append-scope/run.log) |
| `node scripts/test-agent-goal-asset-handle-observation.mjs` | 0 | 通过 |  | [输出](related/observation/test-agent-goal-asset-handle-observation/run.log) |
| `node scripts/test-agent-goal-board-criteria.mjs` | 1 | 未执行（夹具缺失） | `work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run5-board-criterion.json` | [输出](related/fixture-probes/test-agent-goal-board-criteria/run.log) |
| `node scripts/test-agent-goal-complete-race.mjs` | 1 | 未执行（夹具缺失） | `work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run8-complete-race.json` | [输出](related/fixture-probes/test-agent-goal-complete-race/run.log) |
| `node scripts/test-agent-goal-context-budget.mjs` | 0 | 通过 |  | [输出](related/observation/test-agent-goal-context-budget/run.log) |
| `node scripts/test-agent-goal-context-continuation.mjs` | 0 | 通过 |  | [输出](related/observation/test-agent-goal-context-continuation/run.log) |
| `node scripts/test-agent-goal-context-resume.mjs` | 0 | 通过 |  | [输出](related/observation/test-agent-goal-context-resume/run.log) |
| `node scripts/test-agent-goal-context-size.mjs` | 0 | 通过 |  | [输出](related/observation/test-agent-goal-context-size/run.log) |
| `node scripts/test-agent-goal-correction-segment.mjs` | 1 | 未执行（夹具缺失） | `work/agent-runs/20261102-m1-resume/fixtures/m1-correction-limit-20261103.json` | [输出](related/fixture-probes/test-agent-goal-correction-segment/run.log) |
| `node scripts/test-agent-goal-decision-abandon.mjs` | 1 | 未执行（夹具缺失） | `work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run8-decision-cancel.json` | [输出](related/fixture-probes/test-agent-goal-decision-abandon/run.log) |
| `node scripts/test-agent-goal-decision-correction.mjs` | 0 | 通过 |  | [输出](related/observation/test-agent-goal-decision-correction/run.log) |
| `node scripts/test-agent-goal-decision-schema.mjs` | 0 | 通过 |  | [输出](related/observation/test-agent-goal-decision-schema/run.log) |
| `node scripts/test-agent-goal-delivery-finalization.mjs` | 1 | 部分执行，历史用例未执行 | `work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-bounded-layout-native-stopped-final.json` | [输出](related/observation/test-agent-goal-delivery-finalization/run.log) |
| `node scripts/test-agent-goal-evidence-facts.mjs` | 1 | 未执行（夹具缺失） | `work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run5-final.json` | [输出](related/fixture-probes/test-agent-goal-evidence-facts/run.log) |
| `node scripts/test-agent-goal-evidence-guard-diag.mjs` | 0 | 通过 |  | [输出](related/observation/test-agent-goal-evidence-guard-diag/run.log) |
| `node scripts/test-agent-goal-integration.mjs` | 0 | 通过 |  | [输出](related/observation/test-agent-goal-integration/run.log) |
| `node scripts/test-agent-goal-known-decision-recovery.mjs` | 1 | 未执行（夹具缺失） | `work/agent-runs/20261027-autonomy-native-acceptance/native-7-durable-run.json` | [输出](related/fixture-probes/test-agent-goal-known-decision-recovery/run.log) |
| `node scripts/test-agent-goal-known-stop-resume.mjs` | 0 | 通过 |  | [输出](related/observation/test-agent-goal-known-stop-resume/run.log) |
| `node scripts/test-agent-goal-layout-coverage.mjs` | 0 | 通过 |  | [输出](related/observation/test-agent-goal-layout-coverage/run.log) |
| `node scripts/test-agent-goal-layout-source-scope.mjs` | 1 | 未执行（夹具缺失） | `work/agent-runs/20261027-autonomy-native-acceptance/run-boot8-rework-result.json` | [输出](related/fixture-probes/test-agent-goal-layout-source-scope/run.log) |
| `node scripts/test-agent-goal-lifecycle-host.mjs` | 0 | 通过 |  | [输出](related/observation/test-agent-goal-lifecycle-host/run.log) |
| `node scripts/test-agent-goal-local-model-scope.mjs` | 0 | 通过 |  | [输出](related/observation/test-agent-goal-local-model-scope/run.log) |
| `node scripts/test-agent-goal-media-evidence.mjs` | 1 | 未执行（夹具缺失） | `work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run5-evidence.json` | [输出](related/fixture-probes/test-agent-goal-media-evidence/run.log) |
| `node scripts/test-agent-goal-model-context.mjs` | 0 | 通过 |  | [输出](related/observation/test-agent-goal-model-context/run.log) |
| `node scripts/test-agent-goal-multistep-delivery.mjs` | 1 | 未执行（夹具缺失） | `work/build-cache/stk-fixtures/multistep-story-run.json` | [输出](related/fixture-probes/test-agent-goal-multistep-delivery/run.log) |
| `node scripts/test-agent-goal-observation-dispatch.mjs` | 1 | 未执行（夹具缺失） | `work/agent-runs/20261102-m1-resume/fixtures/m1-arrange-unknown-20261103.json` | [输出](related/fixture-probes/test-agent-goal-observation-dispatch/run.log) |
| `node scripts/test-agent-goal-preflight.mjs` | 1 | 部分执行，历史用例未执行 | `work/agent-runs/20261027-autonomy-native-acceptance/preflight-scope.json`<br>`work/agent-runs/20261027-autonomy-native-acceptance/preflight-actual-records.json` | [输出](related/observation/test-agent-goal-preflight/run.log) |
| `node scripts/test-agent-goal-process-facts.mjs` | 1 | 未执行（夹具缺失） | `work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run8-process.json` | [输出](related/fixture-probes/test-agent-goal-process-facts/run.log) |
| `node scripts/test-agent-goal-production-loop.mjs` | 0 | 通过 |  | [输出](related/observation/test-agent-goal-production-loop/run.log) |
| `node scripts/test-agent-goal-read-receipt.mjs` | 1 | 未执行（夹具缺失） | `work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run5-paused.json` | [输出](related/observation/test-agent-goal-read-receipt/run.log) |
| `node scripts/test-agent-goal-review-facts.mjs` | 1 | 未执行（夹具缺失） | `work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run7-review.json` | [输出](related/fixture-probes/test-agent-goal-review-facts/run.log) |
| `node scripts/test-agent-goal-review-scope.mjs` | 1 | 未执行（夹具缺失） | `work/agent-runs/20261102-m1-resume/fixtures/m1-stopped-20261103.json` | [输出](related/fixture-probes/test-agent-goal-review-scope/run.log) |
| `node scripts/test-agent-goal-rework-eligibility.mjs` | 1 | 未执行（夹具缺失） | `work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/run-bad-blocked-rework.json` | [输出](related/fixture-probes/test-agent-goal-rework-eligibility/run.log) |
| `node scripts/test-agent-goal-stop-reason.mjs` | 0 | 通过 |  | [输出](related/observation-final/test-agent-goal-stop-reason/run.log) |
| `node scripts/test-agent-goal-supervisor.mjs` | 0 | 通过 |  | [输出](related/observation/test-agent-goal-supervisor/run.log) |
| `node scripts/test-agent-goal-text-row-role.mjs` | 1 | 未执行（夹具缺失） | `work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run8-text-rows.json` | [输出](related/fixture-probes/test-agent-goal-text-row-role/run.log) |
| `node scripts/test-agent-goal-tool-validate-preflight.mjs` | 1 | 未执行（夹具缺失） | `work/agent-runs/20261102-m1-resume/fixtures/m1-arrange-unknown-20261103.json` | [输出](related/fixture-probes/test-agent-goal-tool-validate-preflight/run.log) |
| `node scripts/test-agent-goalrun-history.mjs` | 0 | 通过 |  | [输出](related/observation/test-agent-goalrun-history/run.log) |
| `node scripts/test-agent-goalrun-read-tools.mjs` | 0 | 通过 |  | [输出](related/observation/test-agent-goalrun-read-tools/run.log) |
| `node scripts/test-agent-goalrun-replay.mjs` | 0 | 通过 |  | [输出](related/observation/test-agent-goalrun-replay/run.log) |
| `node scripts/test-agent-goalrun-ui.mjs` | 0 | 通过 |  | [输出](related/observation/test-agent-goalrun-ui/run.log) |
| `node scripts/test-agent-image-count.mjs` | 0 | 通过 |  | [输出](related/observation/test-agent-image-count/run.log) |
| `node scripts/test-agent-image-edit-rework.mjs` | 0 | 通过 |  | [输出](related/observation/test-agent-image-edit-rework/run.log) |
| `node scripts/test-agent-image-output-options.mjs` | 0 | 通过 |  | [输出](related/observation/test-agent-image-output-options/run.log) |
| `node scripts/test-agent-local-execution-scope.mjs` | 1 | 未执行（夹具缺失） | `work/agent-runs/20261028-backlog-completion/m1/native/inspect-m1.mjs`<br>`work/build-cache/agent-native-fixtures/comfy-templates.json` | [输出](related/fixture-probes/test-agent-local-execution-scope/run.log) |
| `node scripts/test-agent-local-scope-models-signature.mjs` | 1 | 未执行（夹具缺失） | `work/agent-runs/20261102-m1-resume/fixtures/m1-native-state.json` | [输出](related/fixture-probes/test-agent-local-scope-models-signature/run.log) |
| `node scripts/test-agent-manual-group-repeat.mjs` | 0 | 通过 |  | [输出](related/observation/test-agent-manual-group-repeat/run.log) |
| `node scripts/test-agent-media-integration.mjs` | 0 | 通过 |  | [输出](related/observation/test-agent-media-integration/run.log) |
| `node scripts/test-agent-media-offline-chain.mjs` | 0 | 通过 |  | [输出](related/observation/test-agent-media-offline-chain/run.log) |
| `node scripts/test-agent-media-ui.mjs` | 0 | 通过 |  | [输出](related/observation/test-agent-media-ui/run.log) |
| `node scripts/test-agent-multi-chain.mjs` | 0 | 通过 |  | [输出](related/observation/test-agent-multi-chain/run.log) |
| `node scripts/test-agent-multi-human.mjs` | 0 | 通过 |  | [输出](related/observation/test-agent-multi-human/run.log) |
| `node scripts/test-agent-p18-g2.mjs` | 0 | 通过 |  | [输出](related/observation-final/test-agent-p18-g2/run.log) |
| `node scripts/test-agent-paid-budget.mjs` | 0 | 通过 |  | [输出](related/observation/test-agent-paid-budget/run.log) |
| `node scripts/test-agent-paid-edits-chain.mjs` | 0 | 通过 |  | [输出](related/observation/test-agent-paid-edits-chain/run.log) |
| `node scripts/test-agent-paid-enhance-chain.mjs` | 0 | 通过 |  | [输出](related/observation/test-agent-paid-enhance-chain/run.log) |
| `node scripts/test-agent-paid-lighting-chain.mjs` | 0 | 通过 |  | [输出](related/observation/test-agent-paid-lighting-chain/run.log) |
| `node scripts/test-agent-persistent-conversation-continue.mjs` | 0 | 通过 |  | [输出](related/observation/test-agent-persistent-conversation-continue/run.log) |
| `node scripts/test-agent-planning-model-context.mjs` | 0 | 通过 |  | [输出](related/observation/test-agent-planning-model-context/run.log) |
| `node scripts/test-agent-planning-output-boundary.mjs` | 0 | 通过 |  | [输出](related/observation/test-agent-planning-output-boundary/run.log) |
| `node scripts/test-agent-planreq-entry.mjs` | 0 | 通过 |  | [输出](related/observation/test-agent-planreq-entry/run.log) |
| `node scripts/test-agent-planreq-replay.mjs` | 0 | 通过 |  | [输出](related/observation/test-agent-planreq-replay/run.log) |
| `node scripts/test-agent-produced-group-video-frames.mjs` | 0 | 通过 |  | [输出](related/observation/test-agent-produced-group-video-frames/run.log) |
| `node scripts/test-agent-programmatic-delivery-evidence.mjs` | 1 | 未执行（夹具缺失） | `work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-bounded-layout-native-stopped-final.json`<br>`work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/semantic-layout-native-source-stopped-v15.json`<br>`work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/layout-continuation-authorization.json` | [输出](related/fixture-probes/test-agent-programmatic-delivery-evidence/run.log) |
| `node scripts/test-agent-prompt-context-replay.mjs` | 1 | 未执行（夹具缺失） | `work/build-cache/stk-fixtures/dog-sticker-run.json` | [输出](related/fixture-probes/test-agent-prompt-context-replay/run.log) |
| `node scripts/test-agent-read-output-preflight.mjs` | 0 | 通过 |  | [输出](related/observation/test-agent-read-output-preflight/run.log) |
| `node scripts/test-agent-reused-asset-delivery.mjs` | 1 | 部分执行，历史用例未执行 | `work/agent-runs/20261027-autonomy-native-acceptance/supervisor-context-fixture.json` | [输出](related/observation/test-agent-reused-asset-delivery/run.log) |
| `node scripts/test-agent-rework-scope-preservation.mjs` | 0 | 通过 |  | [输出](related/observation/test-agent-rework-scope-preservation/run.log) |
| `node scripts/test-agent-run-details-browser.mjs` | 1 | 未执行（夹具缺失） | `work/build-cache/stk-fixtures/real-runs-today.json` | [输出](related/fixture-probes/test-agent-run-details-browser/run.log) |
| `node scripts/test-agent-run-details-ux.mjs` | 1 | 未执行（夹具缺失） | `work/build-cache/stk-fixtures/real-runs-today.json` | [输出](related/fixture-probes/test-agent-run-details-ux/run.log) |
| `node scripts/test-agent-run-feed-delivery-view.mjs` | 1 | 未执行（夹具缺失） | `work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-bounded-layout-native-stopped-final.json`<br>`work/agent-runs/20261027-autonomy-native-acceptance/isolated-programmatic-delivery-evidence/work/closed44-evidence-packet.json` | [输出](related/fixture-probes/test-agent-run-feed-delivery-view/run.log) |
| `node scripts/test-agent-run-main-thread.mjs` | 0 | 通过 |  | [输出](related/observation-final/test-agent-run-main-thread/run.log) |
| `node scripts/test-agent-runtime-conversation-guards.mjs` | 0 | 通过 |  | [输出](related/observation/test-agent-runtime-conversation-guards/run.log) |
| `node scripts/test-agent-script-default-review-resume.mjs` | 1 | 未执行（夹具缺失） | `work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/run-default-review-false-failure.json` | [输出](related/fixture-probes/test-agent-script-default-review-resume/run.log) |
| `node scripts/test-agent-script-narrative-review.mjs` | 1 | 未执行（夹具缺失） | `work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/run-native-script-recheck-rejected.json`<br>`work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-narrative-unsubmitted-skill-preflight.json` | [输出](related/fixture-probes/test-agent-script-narrative-review/run.log) |
| `node scripts/test-agent-sections-source-priority.mjs` | 0 | 通过 |  | [输出](related/observation/test-agent-sections-source-priority/run.log) |
| `node scripts/test-agent-storyboard-planning.mjs` | 0 | 通过 |  | [输出](related/observation/test-agent-storyboard-planning/run.log) |
| `node scripts/test-agent-video-duration-policy.mjs` | 0 | 通过 |  | [输出](related/observation/test-agent-video-duration-policy/run.log) |
| `node scripts/test-agent-video-plan-options.mjs` | 0 | 通过 |  | [输出](related/observation/test-agent-video-plan-options/run.log) |
| `node scripts/test-codex-key-order.mjs` | 0 | 通过 |  | [输出](related/observation/test-codex-key-order/run.log) |
| `node scripts/test-codex-schema-types.mjs` | 0 | 通过 |  | [输出](related/observation/test-codex-schema-types/run.log) |
| `node scripts/test-codex-strict-adapter.mjs` | 1 | 部分执行，历史用例未执行 | `work/agent-runs/20261103-codex-runtime/fixtures/codex-run-unlanded-append.json` | [输出](related/observation/test-codex-strict-adapter/run.log) |
| `node scripts/test-codex-structured-output.mjs` | 0 | 通过 |  | [输出](related/observation/test-codex-structured-output/run.log) |
| `node scripts/test-negative-image-reconcile.mjs` | 1 | 未执行（夹具缺失） | `work/native-negative-fixture.json`<br>`work/agent-runs/20261027-autonomy-native-acceptance/isolated-negative-image-reconcile/work/native-negative-fixture.json`<br>`work/build-cache/agent-native-fixtures/agent-runtime.json` | [输出](related/fixture-probes/test-negative-image-reconcile/run.log) |

## 交付与留存

本轮补丁只包含相对同步起点的 25 个文件，覆盖 8 个产品模块、15 个测试脚本、1 个测试辅助文件和使用说明。`git apply --reverse --check --whitespace=error-all work/build-cache/ux-q/ux-q.patch` 退出 0，已核对补丁完整对应当前工作区。交付报告及验证证据另存于本目录。[本轮源码、测试和说明的补丁](ux-q.patch)

验收完成后，沙箱执行策略拒绝了清理本轮 `dist`、缓存、临时文件和测试副本的命令，返回 `blocked by policy`。删除未开始，释放空间为 0。上述目录保留在本工作区的 `work/build-cache/ux-q/`，可继续核对同轮产物。
