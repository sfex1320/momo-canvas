P18-W16c：名单 32 项均已复跑，22 项退出 0，10 项仍失败。修复 22 项测试基础设施；剩余 8 项契约候选冲突、2 项历史夹具缺失。修改 24 个名单内测试脚本，完整清单在 [changed-files.json](changed-files.json)，补丁在 [tests.patch](tests.patch)。产品、Rust 与界面没有修改；本轮仅修测试宿主和夹具接线。

临时产物清理被自动审批拒绝，返回理由仅为 `blocked by policy`，命令未启动。`work/build-cache/p18-w16c` 全部保留，释放空间为 0；未换工具、命令或权限模式绕过。验证与最终证据不受影响。见 [cleanup.json](cleanup.json)，需主仓维护方在其执行环境处理。

| 验证 | 退出码 | 范围 |
| --- | ---: | --- |
| 名单逐项并行、失败项串行确认 | 22 项为 0 / 10 项为 1 | 32 项全部实际执行，无 skip、无超时转通过；[最终逐项结果](final-results.json) |
| bundle-check（仅一次） | 0 | {"passed":162,"failed":0,"unsupported":23,"partial":12,"elapsedMs":889735}；只打包，不等于整套业务回归通过 |
| TypeScript --noEmit | 0 | 安装的项目 TypeScript 编译器 |
| 24 个修改脚本语法 / diff / 断言审计 | 0 / 0 / 通过；[审计记录](audit.json) | 只检查本次实际改动 |

前后口径：主仓提供的 32 项原结果均为 1，保存在 [baseline-results.json](baseline-results.json)；本工作区首次复现也均失败，见 [initial-results.json](initial-results.json)。最终 22/32 通过，10/32 失败，重复串行运行未出现转通过项；[并行原始结果](final-first.json)、[失败项串行结果](final-second.json) 和各项完整日志均保留。列表驱动自身退出 0 仅表示报告已写完，不能代表 32 项全通过。

修复范围：为源码片段补实际 derivedTask/封存/Store 历史守卫；补缺失的只读宿主与未使用端口（未覆盖端口调用即失败）；优先使用真实纯模块；修 Windows 模块路径、历史可执行夹具的 loader 和证据输出位置。原生 IO、模型、运输和应用端口仍受控。说明审核的桩改按现行 v2 精确 key 对象回包，缺失/重复/跨 owner/越界/false/unknown 等判定全部保留；修订正文用真实 renderer 重建。没有删除用例、放宽质量或长度门槛、改 skip 或伪造历史快照。

未采用“期望过时”直接改断言。八项冲突逐项执行了 git log -S，详见 [behavior-history.json](behavior-history.json)。能追到的 3292f9e8 是工作区检查点提交，说明未明确确认这些具体行为；其他查询没有对应提交记录。AGENTS 也没有足够明确的该项决策，因此保留原断言和产品行为，作为第三类契约候选交 Claude 判定。尤其参数拒绝恢复：旧错误是“采用只接受原句柄”，当前相同 gap=20 先报“间距须为32至400”；[直接只读验证](observation-dispatch-input.json) 证明不是当前参数已经合法，也不能据此把未知状态改成未派发。

两项环境失败的缺失路径已实际检查，见 [missing-fixtures.json](missing-fixtures.json)。只改证据写入位置，未拼造 60938 字/62551 字历史输入、模型目录或旧 Host。需 Claude 在主仓补齐原文件并重跑；补齐之前不能声称已覆盖后续业务断言。

端口固定 2000–2049；名单重跑使用 5 路，每路独占 10 个端口，避免第 6 路超出授权范围。TEMP/TMP/TMPDIR、缓存、浏览器临时目录与本轮证据均在本工作区 G 盘。没有安装依赖、改 AGENTS、委派子 Agent/外部服务、另起 Codex CLI、提交或推送。没有运行真实 Python/OCR/GPU/ComfyUI/付费模型，也没有启动、重启或强杀 MOMO。界面无变化，本次不需要三主题或原生 GUI 截图。整套业务回归仍由 Claude 在主仓运行。

复现：

```powershell
$qaRoot = Join-Path (Get-Location) 'work/build-cache/p18-w16c'
$env:TEMP=$qaRoot; $env:TMP=$qaRoot; $env:TMPDIR=$qaRoot
$env:MOMO_QA_PORT_BASE='2000'; $env:MOMO_QA_PORT='2000'; $env:MOMO_QA_PORT_END='2049'
$env:MOMO_QA_NODE_MODULES='C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules'
$env:MOMO_QA_ONLY_FILE='work/build-cache/p18-outside2/list-w16c.txt'
node work/build-cache/p18-w16c/run-outside.mjs . work/build-cache/p18-w16c/rerun 5 400
```

| 测试名 | 失败原因 | 类别 | 处理 | 修后退出码 |
| --- | --- | --- | --- | ---: |
| `test-agent-append-landing-consistency.mjs` | 抽取 Runtime/Bridge 后未注入 isAgentDerivedKind 等新依赖。 | 测试基础设施问题 | 导出真实 derivedTask 到原宿主环境；原落图、撤回、固定 ID、旧任务及预算断言全部保留。 | 0 |
| `test-agent-append-landing-ready-entry.mjs` | 同上，ready 原入口的 Runtime/Bridge 片段遗漏派生类型守卫。 | 测试基础设施问题 | 注入真实 derivedTask，继续验证原锁、controller、撤回与执行分流。 | 0 |
| `test-agent-codex-receipts.mjs` | changeAgentRuns AST 片段遗漏 captureAgentDerivedHistory/assertAgentDerivedHistory。 | 测试基础设施问题 | 按真实 Store import 取两项守卫；原原地篡改、拒绝后内存和磁盘不变断言保留。 | 0 |
| `test-agent-comfy-policy-confirm.mjs` | 完整 Store 的 models/codexBridge 边界桩只提供旧导出。 | 测试基础设施问题 | 真实指纹保留；新增未使用端口链接后调用即抛错，完整 Store/本地 JSON 仍实际执行。 | 0 |
| `test-agent-content-persistence.mjs` | 测试希望普通整稿续改清除当前 repair；产品已有字段保护合同，拒绝清除。 | 产品缺陷（契约候选，待 Claude 判定） | 保留断言与产品保护；需 Claude 决定普通返工能否退出字段保护合同。 | 1 |
| `test-agent-conversation-adopt-current.mjs` | 借用 Engine 片段时把后来追加的组内用例也截入，缺少其 manual fixture 闭包和分组辅助导出。 | 测试基础设施问题 | 分别绑定原 Engine 与原 manual fixture；保留全部 7 组断言，追加的组内用例保持 complete-manual 原语义。 | 0 |
| `test-agent-conversation-asset-input.mjs` | imageAutoSize 桩只抽取 isAutoImageSize，缺 resolveImageSize。 | 测试基础设施问题 | 改为载入真实 imageAutoSize 纯模块；PNG/JPEG/WebP 文件及原解码、拒绝、确认断言保留。 | 0 |
| `test-agent-conversation-film-post.mjs` | 偏好桩未归一化 undefined；私有 Engine 分支缺 workflowDecisionScope 和完整任务字段。 | 测试基础设施问题 | 偏好空值归一化；用真实 captureAgentConversationDecisionScope 建本轮基线并传入原执行入口，补齐夹具字段。 | 0 |
| `test-agent-conversation-media-recovery.mjs` | 只读历史可执行夹具缺 Markdown loader，且自身输出仍指向 work/agent-runs。 | 测试基础设施问题 | 只读原夹具后在 MOMO_QA_EVIDENCE 下复制运行，改输出目录并加载真实 Markdown；原夹具不改。 | 0 |
| `test-agent-conversation-ui.mjs` | autonomous + ready 时，测试要求没有“继续任务”，当前 RunMessage 明确展示该入口。 | 产品缺陷（契约候选，待 Claude 判定） | 保留原 UI 断言；需决定 ready 自主任务的手动继续入口契约。 | 1 |
| `test-agent-creative-scope.mjs` | 测试要求 brief.data.text 严格等于 goal；当前 composeAgentGoalPrompt 同时保留 goal 和模型规划原文。 | 产品缺陷（契约候选，待 Claude 判定） | 保留严格等值和 12000 字边界断言；需决定源 prompt 是否应保留模型规划。 | 1 |
| `test-agent-design-delivery-lifecycle.mjs` | 任务卡新增 Board selector/Thumb 等导入，宿主漏 React hooks、原生及总控端口。 | 测试基础设施问题 | 补齐受控 selector、React 与未调用端口；三项原交付/切板/切对话取消断言保留。 | 0 |
| `test-agent-execution-local-scope.mjs` | latestTasks 私有表达式新增 selected 闭包和两个类型/封存守卫。 | 测试基础设施问题 | 同时抽取真实 selected 表达式，载入真实 taskDisposition/derivedTask 守卫。 | 0 |
| `test-agent-explanation-contract.mjs` | 抽取返工函数后漏 isAgentTaskDispositionProtected。 | 测试基础设施问题 | 显式导入真实封存守卫，不改返工和权限断言。 | 0 |
| `test-agent-explanation-review-schema-integration.mjs` | 完整 Store 与审核的 models/llm/runner 边界桩缺当前导出。 | 测试基础设施问题 | 真实指纹与业务端口保留，未覆盖端口调用即失败；5 种 v2 回包及 Store 保存路径保留。 | 0 |
| `test-agent-explanation-review-scope.mjs` | 同类缺导出；受控回包仍用 v1 checks 数组，修订夹具又把旧渲染正文配给新请求。 | 测试基础设施问题 | 桩按当前 v2 schema 构造精确 key 对象；缺失、重复、越界、false、unknown 等断言保留；新修订正文由真实 renderer 重建。 | 0 |
| `test-agent-feed-codex-recovery.mjs` | Board selector/Thumb 新导入绕过原受控画布宿主。 | 测试基础设施问题 | 补同一宿主的 selector/预览边界，保留未知结果、成功任务及非图片恢复入口断言。 | 0 |
| `test-agent-feed-known-preflight.mjs` | Board selector 新导入使真实 boardStore 进入不完整 ReactFlow 桩。 | 测试基础设施问题 | 补同一受控画布的 selector/预览边界；typed 证明、peer、费用、旧数据断言保留。 | 0 |
| `test-agent-feed-stop-during-continue.mjs` | 同类新增 selector/预览导入未隔离。 | 测试基础设施问题 | 补原宿主边界，保留继续中可停止、重复点击只提交一次断言。 | 0 |
| `test-agent-film-post-audio-confirmation.mjs` | normalizeAgentAssistantPreferences 桩把 undefined 原样返回，读取 localExecutionScope 抛错。 | 测试基础设施问题 | 空偏好返回对象，保留真实音轨问答、取消与来源拒绝等 25 组检查。 | 0 |
| `test-agent-generic-text-body.mjs` | Windows 路径插入 JS 字符串被转义；模型、Ollama、runner 桩缺新导出。 | 测试基础设施问题 | 模块路径规范为正斜杠，未覆盖导出调用即失败；原正文、长度、来源、越界与旧回放断言保留。 | 0 |
| `test-agent-goal-answer-scope.mjs` | Bridge 片段漏 derivedOutputKeys 及实际守卫；证据写 work/answer-scope。 | 测试基础设施问题 | 抽取真实别名并导入真实纯守卫；输出改为 MOMO_QA_EVIDENCE。 | 0 |
| `test-agent-goal-append-scope.mjs` | Runtime AST 宿主缺 localExecutionScope/taskDisposition/derivedTask 与读输出、落图预检端口。 | 测试基础设施问题 | 真实模块导出补齐；受控读输出和预检端口验证原计划 schema，完整 Runtime/Host/Scheduler 的 37 项范围断言保留。 | 0 |
| `test-agent-goal-asset-handle-observation.mjs` | 测试要求协议明确“先 assets.search”；当前协议描述 Host 对过期历史搜索按同查询/ID/来源自动刷新。 | 产品缺陷（契约候选，待 Claude 判定） | 未把文字匹配改宽；需核定显式搜索与 Host 刷新是否为已批准行为。 | 1 |
| `test-agent-goal-catalog-scope.mjs` | 禁止新媒体生成的目标，现在还广告 enhanceLocal/vectorize 免费派生类型；测试只允许三个文字类型。 | 产品缺陷（契约候选，待 Claude 判定） | 保留精确类型列表；需决定该禁令是否也排除免费派生任务。 | 1 |
| `test-agent-goal-context-continuation.mjs` | 缺 work/context-continuation/original-overflow.json（原 60938 字输入）。 | 依赖本机环境或真实服务（历史夹具缺失） | 仅修输出到独占证据目录；不拼造历史超限输入。需主仓提供原夹具后重跑。 | 1 |
| `test-agent-goal-evidence-facts.mjs` | plan.ts 声明片段缺 AGENT_DERIVED_FIELDS、schema/数据/来源校验依赖。 | 测试基础设施问题 | 显式导入全部实际调用的真实 derivedTask 导出，保留 12 组原证据与严格输出断言。 | 0 |
| `test-agent-goal-known-decision-recovery.mjs` | content/Store 桩缺当前导出，模型目录为空而无法核对真实冻结模型。 | 测试基础设施问题 | 使用真实 content 纯函数，补 useAgentRuns，并从原 run 构造同 role/key 的受控冻结目录；303 项原恢复/拒绝检查保留。 | 0 |
| `test-agent-goal-layout-coverage.mjs` | 旧正例只有位置回执；当前分区判定要求 semantic sections/sectionSource，泛化“清晰分区排版”又无唯一分区名。 | 产品缺陷（契约候选，待 Claude 判定） | 保留全部位置与覆盖断言，不伪造分区来源；需判定旧通用布局要求是否应触发新语义分区。 | 1 |
| `test-agent-goal-layout-source-scope.mjs` | 实际冻结来源仍进入语义分区检查，但手造位置回执缺 sections/sectionSource，原正例被拒。 | 产品缺陷（契约候选，待 Claude 判定） | 保留原实际 run、原文范围和全板位置断言；需决定兼容契约后补真正有效的语义回执或修产品。 | 1 |
| `test-agent-goal-model-context.mjs` | 缺 work/model-context/{original-context.json,model-registry.json,original-goalSupervisorHost.ts}。 | 依赖本机环境或真实服务（历史夹具缺失） | 将输入夹具与输出证据目录拆开；不制造原模型目录/旧 Host。需主仓补齐原文件后重跑。 | 1 |
| `test-agent-goal-observation-dispatch.mjs` | 历史停止原因是“采用只接受原句柄”；当前相同 args 的 gap=20 先被“间距须为32至400”拒绝，无法精确重现旧错误。 | 产品缺陷（契约候选，待 Claude 判定） | 保留未知状态与精确拒绝证明；未将未知回执伪造成未派发，需决定历史验证协议的兼容策略。 | 1 |
