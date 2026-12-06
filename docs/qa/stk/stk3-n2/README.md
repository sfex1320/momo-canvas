# stk3-n2：Agent 画布清洁与规划

基线 `b51140fa`。只修改本工作区，不提交、不推送，不读 AppData、不请求真实模型。构建、缓存、临时文件都在 G 盘；QA 端口 3240–3259。

## 改动与验收边界

- 规划与总控追加任务共用校验：静态插图/海报/图片走 imageGen；storyboard 仅用于视频分镜，上游必须约定逐镜 time 或原生时段合同。可选/错误类型的 Schema、混合字段、否定和视频封面均有用例。
- 新任务和返工都不再创建或更新质量便签；旧便签原样保留。检查详情从任务记录呈现，旧版工作分区使用带 run/revision/任务账本指纹的记录证明，不建空交付组；原成品、复用、来源和几何验收继续执行。
- 落图标题最多 16 字；本例为「原话」「故事」「插图 1 · 清晨森林相遇」「插图 2 · 溪边渡河」。完整目标、合同、prompt 和依赖不改。共享 Wire 落图入口的受控方案同样采用短名；普通手动布线入口保持原调用形式。
- 结构化文本只转换阅读副本，原 JSON 留在 result/attempt，来源比较和下游消费仍读原文。普通文本继续可编辑；JSON 阅读稿只读。Agent 文本节点的工作要求与控件不铺在画布，执行要求进入任务卡详细记录，手动文本节点保留编辑控件。
- 使用说明已同步。无新增生产异步入口，run-task-coverage 无需新增登记；该测试实跑退出 0。bridge.ts 仅改质量便签段，plan.ts 仅资源校验段，未改 n1/q 的字段校验、执行分类或模型模块。

## 测试结果

共 76 个明确单项：57 通过（退出 0），19 因工作区缺历史夹具未通过（退出 1），逐项日志如下。tsc 退出 0；最终 npm 构建退出 0；唯一一次最终 --bundle-check 退出 0（63 通过、0 失败、13 不支持静态预检、15 部分覆盖）。静态预检不能替代缺夹具的业务验收。

回归驱动一律 --normal，MOMO_QA_JOBS=1/MOMO_QA_BROWSER_JOBS=1。早轮复现：可读文本缺函数退出 1；规划 8 通过/12 失败；质量分区缺交付退出 1；返工作用域 43 通过/2 失败。之后修复并实跑为通过。首轮 tsc 的 Array.at 不兼容已改为 ES2020 索引写法。

扩展选择曾包含会递归展开大量测试的 test-canvas-subscription-regressions.mjs，已在它执行前停止该轮驱动；已完成单项保留结果，运行提示冒烟另补跑退出 0。最终针对受影响 UI/宿主的 agent-final 9 项、board-final 1 项、run-chips-final 1 项驱动均退出 0；agent-final 有 1 项实际依赖未变而命中缓存。汇总不是一次整套全绿回归。截图复核后，仅把新增 UI 测试的未知 blue 主题键改为项目真实 dark，增加三主题实际颜色非空且互异断言；screens-final 单项实际浏览器补跑退出 0。产品代码未变，未重复整批 bundle-check；该 QA 脚本修正晚于静态预检，但实际执行已验证。

```powershell
# 全部命名列表按下表；最后一次预检对同一命名集合执行
node scripts/run-p13-integ.mjs --normal <test-x.mjs ...>
node scripts/run-p13-integ.mjs --normal --skip-build --family=agent <受影响界面单项 ...>
node scripts/run-p13-integ.mjs --normal --skip-build --family=board test-board-agent-cold-storage-ui.mjs
node scripts/run-p13-integ.mjs --normal --skip-build --family=run test-run-chips-runtime.mjs
npm run build -- --configLoader runner --outDir work/build-cache/stk3-n2/dist
node scripts/run-p13-integ.mjs --normal --bundle-check <同一命名集合 ...>
```

| 测试 | 退出码 | 结果 |
| --- | ---: | --- |
| [test-agent-arrange-precondition.mjs](logs/test-agent-arrange-precondition.log) | 1 | 缺历史夹具；需主仓补跑 |
| [test-agent-call-limit-raise.mjs](logs/test-agent-call-limit-raise.log) | 0 | 通过 |
| [test-agent-canvas-clean-ui.mjs](logs/test-agent-canvas-clean-ui.log) | 0 | 通过 |
| [test-agent-canvas-clean.mjs](logs/test-agent-canvas-clean.log) | 0 | 通过 |
| [test-agent-content-contracts.mjs](logs/test-agent-content-contracts.log) | 1 | 缺历史夹具；需主仓补跑 |
| [test-agent-content-scheduler.mjs](logs/test-agent-content-scheduler.log) | 0 | 通过 |
| [test-agent-conversation-decision-scope.mjs](logs/test-agent-conversation-decision-scope.log) | 0 | 通过 |
| [test-agent-conversation-review-resume.mjs](logs/test-agent-conversation-review-resume.log) | 1 | 缺历史夹具；需主仓补跑 |
| [test-agent-conversation-ui.mjs](logs/test-agent-conversation-ui.log) | 0 | 通过 |
| [test-agent-creative-scope.mjs](logs/test-agent-creative-scope.log) | 0 | 通过 |
| [test-agent-ctx-capabilities.mjs](logs/test-agent-ctx-capabilities.log) | 0 | 通过 |
| [test-agent-derived-evidence.mjs](logs/test-agent-derived-evidence.log) | 0 | 通过 |
| [test-agent-derived-manual-media.mjs](logs/test-agent-derived-manual-media.log) | 0 | 通过 |
| [test-agent-derived-sections.mjs](logs/test-agent-derived-sections.log) | 0 | 通过 |
| [test-agent-design-delivery-lifecycle.mjs](logs/test-agent-design-delivery-lifecycle.log) | 1 | 缺历史夹具；需主仓补跑 |
| [test-agent-explanation-contract.mjs](logs/test-agent-explanation-contract.log) | 1 | 缺历史夹具；需主仓补跑 |
| [test-agent-feed-codex-recovery.mjs](logs/test-agent-feed-codex-recovery.log) | 0 | 通过 |
| [test-agent-feed-cost-consent.mjs](logs/test-agent-feed-cost-consent.log) | 0 | 通过 |
| [test-agent-feed-known-preflight.mjs](logs/test-agent-feed-known-preflight.log) | 1 | 缺历史夹具；需主仓补跑 |
| [test-agent-feed-stop-during-continue.mjs](logs/test-agent-feed-stop-during-continue.log) | 0 | 通过 |
| [test-agent-generic-text-body.mjs](logs/test-agent-generic-text-body.log) | 1 | 缺历史夹具；需主仓补跑 |
| [test-agent-goal-catalog-scope.mjs](logs/test-agent-goal-catalog-scope.log) | 0 | 通过 |
| [test-agent-goal-context-budget.mjs](logs/test-agent-goal-context-budget.log) | 0 | 通过 |
| [test-agent-goal-decision-abandon.mjs](logs/test-agent-goal-decision-abandon.log) | 1 | 缺历史夹具；需主仓补跑 |
| [test-agent-goal-integration.mjs](logs/test-agent-goal-integration.log) | 0 | 通过 |
| [test-agent-goal-known-stop-resume.mjs](logs/test-agent-goal-known-stop-resume.log) | 0 | 通过 |
| [test-agent-goal-prompt-preservation.mjs](logs/test-agent-goal-prompt-preservation.log) | 0 | 通过 |
| [test-agent-goal-text-row-role.mjs](logs/test-agent-goal-text-row-role.log) | 1 | 缺历史夹具；需主仓补跑 |
| [test-agent-goal-w16f.mjs](logs/test-agent-goal-w16f.log) | 0 | 通过 |
| [test-agent-goalrun-history.mjs](logs/test-agent-goalrun-history.log) | 0 | 通过 |
| [test-agent-multi-chain.mjs](logs/test-agent-multi-chain.log) | 0 | 通过 |
| [test-agent-multi-native.mjs](logs/test-agent-multi-native.log) | 0 | 通过 |
| [test-agent-multi-runtime.mjs](logs/test-agent-multi-runtime.log) | 0 | 通过 |
| [test-agent-multi-ui.mjs](logs/test-agent-multi-ui.log) | 0 | 通过 |
| [test-agent-p18-g2.mjs](logs/test-agent-p18-g2.log) | 0 | 通过 |
| [test-agent-p19-design-ui.mjs](logs/test-agent-p19-design-ui.log) | 0 | 通过 |
| [test-agent-p19-layout.mjs](logs/test-agent-p19-layout.log) | 0 | 通过 |
| [test-agent-panel-layout.mjs](logs/test-agent-panel-layout.log) | 0 | 通过 |
| [test-agent-persistent-conversation-continue.mjs](logs/test-agent-persistent-conversation-continue.log) | 0 | 通过 |
| [test-agent-prompt-deliverable-contract.mjs](logs/test-agent-prompt-deliverable-contract.log) | 0 | 通过 |
| [test-agent-prompt-hygiene.mjs](logs/test-agent-prompt-hygiene.log) | 0 | 通过 |
| [test-agent-quality-record-sections.mjs](logs/test-agent-quality-record-sections.log) | 0 | 通过 |
| [test-agent-readable-text.mjs](logs/test-agent-readable-text.log) | 0 | 通过 |
| [test-agent-ready-run-continuation.mjs](logs/test-agent-ready-run-continuation.log) | 0 | 通过 |
| [test-agent-run-feed-delivery-view.mjs](logs/test-agent-run-feed-delivery-view.log) | 1 | 缺历史夹具；需主仓补跑 |
| [test-agent-run-presentation-ui.mjs](logs/test-agent-run-presentation-ui.log) | 0 | 通过（依赖缓存） |
| [test-agent-runtime-conversation-guards.mjs](logs/test-agent-runtime-conversation-guards.log) | 0 | 通过 |
| [test-agent-schema-regex-support.mjs](logs/test-agent-schema-regex-support.log) | 0 | 通过 |
| [test-agent-script-review-priority.mjs](logs/test-agent-script-review-priority.log) | 0 | 通过 |
| [test-agent-semantic-canvas-sections.mjs](logs/test-agent-semantic-canvas-sections.log) | 1 | 缺历史夹具；需主仓补跑 |
| [test-agent-semantic-section-requirements.mjs](logs/test-agent-semantic-section-requirements.log) | 0 | 通过 |
| [test-agent-semantic-work-sections.mjs](logs/test-agent-semantic-work-sections.log) | 1 | 缺历史夹具；需主仓补跑 |
| [test-agent-skill-contracts.mjs](logs/test-agent-skill-contracts.log) | 0 | 通过 |
| [test-agent-storyboard-planning.mjs](logs/test-agent-storyboard-planning.log) | 0 | 通过 |
| [test-agent-task-display-title.mjs](logs/test-agent-task-display-title.log) | 0 | 通过 |
| [test-agent-text-count-scope.mjs](logs/test-agent-text-count-scope.log) | 1 | 缺历史夹具；需主仓补跑 |
| [test-agent-text-field-repair.mjs](logs/test-agent-text-field-repair.log) | 1 | 缺历史夹具；需主仓补跑 |
| [test-agent-text-length-source-scope.mjs](logs/test-agent-text-length-source-scope.log) | 1 | 缺历史夹具；需主仓补跑 |
| [test-agent-text-review-upstream.mjs](logs/test-agent-text-review-upstream.log) | 1 | 缺历史夹具；需主仓补跑 |
| [test-agent-user-status.mjs](logs/test-agent-user-status.log) | 0 | 通过 |
| [test-board-agent-cold-storage-ui.mjs](logs/test-board-agent-cold-storage-ui.log) | 0 | 通过 |
| [test-canvas-wire-apply.mjs](logs/test-canvas-wire-apply.log) | 0 | 通过 |
| [test-codex-schema-types.mjs](logs/test-codex-schema-types.log) | 0 | 通过 |
| [test-codex-strict-adapter.mjs](logs/test-codex-strict-adapter.log) | 1 | 缺历史夹具；需主仓补跑 |
| [test-codex-structured-output.mjs](logs/test-codex-structured-output.log) | 0 | 通过 |
| [test-director-p1-timeline.mjs](logs/test-director-p1-timeline.log) | 0 | 通过 |
| [test-node-controls.mjs](logs/test-node-controls.log) | 0 | 通过 |
| [test-p13-integ-driver.mjs](logs/test-p13-integ-driver.log) | 0 | 通过 |
| [test-p13-integration-runtime.mjs](logs/test-p13-integration-runtime.log) | 1 | 缺历史夹具；需主仓补跑 |
| [test-parts-vector-runner-runtime.mjs](logs/test-parts-vector-runner-runtime.log) | 0 | 通过 |
| [test-run-chips-runtime.mjs](logs/test-run-chips-runtime.log) | 0 | 通过 |
| [test-run-flow-outcome.mjs](logs/test-run-flow-outcome.log) | 0 | 通过 |
| [test-run-task-coverage.mjs](logs/test-run-task-coverage.log) | 0 | 通过 |
| [test-stk-agent-titles-ui.mjs](logs/test-stk-agent-titles-ui.log) | 0 | 通过 |
| [test-vector-parts-vision-runtime.mjs](logs/test-vector-parts-vision-runtime.log) | 1 | 缺历史夹具；需主仓补跑 |
| [test-vector-structure-optimize.mjs](logs/test-vector-structure-optimize.log) | 0 | 通过 |

## Claude 需在主仓补跑

以下只报告本工作区的实际缺失，不制造替代夹具、不降门槛。矢量视觉冒烟因海报源文件缺失导致解码失败，未把等待超时算作通过。scripts/qa/p18-integ-outside.json 未改，不建议把这些环境缺失登记成产品预期失败。

| 测试 | 缺少的相对路径 |
| --- | --- |
| test-agent-arrange-precondition.mjs | `work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run6-arrange.json` |
| test-agent-content-contracts.mjs | `work/agent-runs/20261017-ollama-recovery/goal-original-selected-image.txt` |
| test-agent-conversation-review-resume.mjs | `work/agent-runs/20261017-t16-unattended/round-2/second-storyboard-rejection-before.json` |
| test-agent-design-delivery-lifecycle.mjs | `work/agent-runs/20261025-design-conversation/variant-native-resumed/normal-reopen-state.json` |
| test-agent-explanation-contract.mjs | `work/agent-runs/20261027-autonomy-native-acceptance/isolated-content-explanation/work/revision27b-fixture.json` |
| test-agent-feed-known-preflight.mjs | `work/agent-runs/20261027-autonomy-native-acceptance/run-boot8-before-continuation.json` |
| test-agent-generic-text-body.mjs | `work/agent-runs/20261028-backlog-completion/native/a1-progress-3.json` |
| test-agent-goal-decision-abandon.mjs | `work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run8-decision-cancel.json` |
| test-agent-goal-text-row-role.mjs | `work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run8-text-rows.json` |
| test-agent-run-feed-delivery-view.mjs | `work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-bounded-layout-native-stopped-final.json` |
| test-agent-semantic-canvas-sections.mjs | `work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-note-v13-structured-review-settled.json` |
| test-agent-semantic-work-sections.mjs | `work/agent-runs/20261102-m1-resume/fixtures/m1-native-state.json` |
| test-agent-text-count-scope.mjs | `work/agent-runs/20261017-ollama-recovery/goal-original-selected-image.txt` |
| test-agent-text-field-repair.mjs | `work/agent-runs/20261017-t16-unattended/round-2/second-storyboard-rejection-before.json` |
| test-agent-text-length-source-scope.mjs | `work/agent-runs/20261027-autonomy-native-acceptance/run-boot8-rework-result.json` |
| test-agent-text-review-upstream.mjs | `work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-note-two-reviews-failed.json` |
| test-codex-strict-adapter.mjs | `work/agent-runs/20261103-codex-runtime/fixtures/codex-run-unlanded-append.json` |
| test-p13-integration-runtime.mjs | `work/build-cache/parts-fixtures/real-20261106/job.fixture.json` |
| test-vector-parts-vision-runtime.mjs | `work/build-cache/parts-fixtures/autumn-poster-screenshot.png` |

静态预检不支持的项：`test-agent-conversation-ui.mjs`、`test-agent-creative-scope.mjs`、`test-agent-design-delivery-lifecycle.mjs`、`test-agent-feed-codex-recovery.mjs`、`test-agent-feed-cost-consent.mjs`、`test-agent-feed-known-preflight.mjs`、`test-agent-feed-stop-during-continue.mjs`、`test-agent-ready-run-continuation.mjs`、`test-agent-runtime-conversation-guards.mjs`、`test-board-agent-cold-storage-ui.mjs`、`test-p13-integ-driver.mjs`、`test-run-flow-outcome.mjs`、`test-run-task-coverage.mjs`。这些项的实际执行结果已单列。

## 规划请求字数

本工作区提供的 agent-native-fixtures/agent-runtime.json 与 stk-fixtures/dog-sticker-run.json 中未找到这次「三句话小狗冒险」的规划回执，后者是另一套表情包任务；未读取 AppData，不能报告那次 527 秒真实请求的实际字数。下面是测试执行 runtime.ts 的真实生产 AST 所构造的离线请求（空画布、两模型最小目录），不是估计值，也不是 token 数；不能用于推断真实会员规划耗时。真实回执需 Claude 在主仓按 planningReceipts.request 另行复核。

| 部分 | 红态字符数 | 修后字符数 |
| --- | ---: | ---: |
| system | 2965 | 3223 |
| user message | 9433 | 10285 |
| system + messages | 12398 | 13508 |
| jsonSchema（独立结构，不计入上一行） | 43632 | 43632 |

各上下文段按 JSON.stringify 后的 UTF-16 字符数，消息还含字段名与分隔符，因此不直接相加等于整条消息：

| 段 | 字符数 |
| --- | ---: |
| goal | 41 |
| hardConstraints | 87 |
| mode | 12 |
| limits | 124 |
| context | 52 |
| lockedModels | 49 |
| models | 141 |
| derivedTasks | 3404 |
| taskSchema | 3744 |
| _momoCapabilityView | 306 |
| sourceImageSizes | 2 |
| tools | 1984 |
| agents | 132 |
| skills | 2 |
| comfyTemplates | 2 |

图片能力现在被正确展开，user message 比红态增加 852 字；本任务未做规划提速，不声称缩短 268 秒等待。原始数值与 runtime SHA 见 [prompt-metrics.json](prompt-metrics.json)。

## 修改断言与测试宿主的理由

- test-agent-conversation-decision-scope：原便签创建/清选区副作用改为返工保留选区且无新便签；「便签发布后改便签」改为「记录保存后改目标正文」必须拒绝，并补额外换选、已选历史便签改稿仍拒绝。原版本/来源/字段返工/CAS 门未减弱。
- test-agent-runtime-conversation-guards：保留 rework-input/reworked 两个同步边界与 revision 7→8 检查，便签存在断言改为原节点仍唯一且无 quality 插入步骤。
- feed-codex-recovery、feed-stop-during-continue、persistent-conversation-continue：补齐原最小宿主缺失的 quality/data/outputAssetIds 字段，符合真实任务形状；恢复、停止、预算与路由断言不变。board-agent-cold-storage-ui 的 AST 宿主导入真实纯展示函数，原关闭/恢复/三主题断言不变。
- 新 readable-text 测试的 readOnly 检查改为 HTML 属性大小写不敏感，兼容 React SSR 的 readOnly 属性序列化；仍要求存在只读属性且普通文本没有只读属性。
- 新 storyboard-planning 正例 Schema 补顶层 required，新增缺 type/required、混合中英字段和封面/动画拒绝/允许路径；均加强实际执行合同检查。
- 新 canvas-clean 夹具的依赖是四条（原话→故事，故事→两图，第一图→第二图）；初稿误写五条已按实际图结构纠正，产品依赖策略未改。夹具使用 structuredClone 防止测试自身修改来源。

## 三主题与窄窗口

真实 SmartCanvas、AgentPanel、AgentRunFeed、LlmTextNode 组件；本地测试插图仅作 UI 夹具，不代表模型出图或真实视觉质量验收。外网请求、浏览器错误均为零，390px 窄窗口无横向溢出。实际画布色：light=#edeef2，dark=#121a2e，black=#171819。
- [desktop-light.png](screenshots/desktop-light.png)
- [desktop-dark.png](screenshots/desktop-dark.png)
- [desktop-black.png](screenshots/desktop-black.png)
- [detail-records.png](screenshots/detail-records.png)
- [narrow-light.png](screenshots/narrow-light.png)
- [narrow-dark.png](screenshots/narrow-dark.png)
- [narrow-black.png](screenshots/narrow-black.png)

## 修改文件

- `docs/使用说明/MOMO自主创作-长任务继续.md`
- `scripts/qa/fixtures/agent-canvas-clean.json`
- `scripts/test-agent-canvas-clean-ui.mjs`
- `scripts/test-agent-canvas-clean.mjs`
- `scripts/test-agent-conversation-decision-scope.mjs`
- `scripts/test-agent-feed-codex-recovery.mjs`
- `scripts/test-agent-feed-stop-during-continue.mjs`
- `scripts/test-agent-persistent-conversation-continue.mjs`
- `scripts/test-agent-quality-record-sections.mjs`
- `scripts/test-agent-readable-text.mjs`
- `scripts/test-agent-runtime-conversation-guards.mjs`
- `scripts/test-agent-storyboard-planning.mjs`
- `scripts/test-board-agent-cold-storage-ui.mjs`
- `src/core/agentRuntime/bridge.ts`
- `src/core/agentRuntime/capabilityDemand.ts`
- `src/core/agentRuntime/conversation.ts`
- `src/core/agentRuntime/derivedCapabilities/multiNative.ts`
- `src/core/agentRuntime/plan.ts`
- `src/core/agentRuntime/runtime.ts`
- `src/core/agentRuntime/semanticCanvasLayout.ts`
- `src/core/agentRuntime/semanticCanvasSections.ts`
- `src/core/agentRuntime/storyboardPlanning.ts`
- `src/core/agentRuntime/taskDisplayTitle.ts`
- `src/core/aiWire.ts`
- `src/core/canvasTask/textContract.ts`
- `src/modules/agent/AgentRunFeed.tsx`
- `src/modules/agent/agentRunPresentation.ts`
- `src/modules/canvas/NodeShell.tsx`
- `src/modules/canvas/nodes/LlmTextNode.tsx`
- `docs/qa/stk/stk3-n2/`：本报告、汇总 JSON、逐项日志、请求字数、截图。

## 运行与清理

本轮各驱动会话均已返回，浏览器由 finally 关闭；完成后 3240–3259 无监听。全局 CIM 进程枚举被环境拒绝，未换工具绕过，因此不声称核清其他全局进程。没有启动、重启或强杀 MOMO。

证据目录约 2 MB，保留逐项日志与有效三主题截图。旧 desktop-blue.png / narrow-blue.png 使用了无效主题键，已作废，不计作三主题验收；删除这些旧截图的命令被环境策略拒绝（blocked by policy）。未改用其他工具删除，未继续清理缓存，本轮约 435 MB 编译与临时产物保留在 G:/Project/momo-wt/stk3-n2/work/build-cache/stk3-n2。清理前已核目标为本工作区普通目录、内部链接点为 0；共享 node_modules 条目为 27，未作修改。所有已提供夹具和主仓缓存不动。
