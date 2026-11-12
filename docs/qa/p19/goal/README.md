# P19 goal：长目标上下文与契约测试

基线 `948e1d76`，只在 `G:/Project/momo-wt/p19-goal` 工作。未调用外部编码服务、网络或真实付费模型，未改 Rust、UI、`agentEngine.ts`、两个排版实现文件、共享预期失败登记；未提交或推送。缓存/构建/临时目录为 `work/build-cache/p19-goal`，QA 范围 1920–1939。

## 实现及压缩规则

新增 `fitAgentGoalContext`，只投影发给决定模型的视图；既有任务、正文、审核和历史回执不被压缩写回。硬上限仍为 **60000 个 JavaScript 字符（UTF-16 code units）**，元数据本身也计入上限。固定顺序如下，每级后重新计数，能提交即停止继续压缩：

| 级别 | 处理 | 明确保留 |
| --- | --- | --- |
| 0 | 沿用 schema/工具 JSON/排版回执去重、证据行默认值和共享初始判断；工具目录 schema 仅做等价去重 | 全部要求、证据及原执行 schema；小请求不加新的压缩标记 |
| 1 | 较早拒绝反馈保留轮数及前 160 字摘要；较长的上一操作说明也只保留首尾及原长度；最新被拒 JSON 改成首尾各 160 字及原长度（SYSTEM 以 responseCharacters 明确它是首尾，不能拼成完整回包）；旧过程消息摘要 160 字，最近 12 条完整 | 最新完整错误（包括 errorSuffix）、最近一次交付拒绝完整原因 |
| 2 | 当前证据正文、任务预览、最近 goal.read_output 回执改为首尾各 160 字、真实 task/attempt/输出来源、原长度及读取参数 | 原正文不改；最新按需读取保留本次实际整段，旧读取才做预览；尚未读全明确 complete=false，读取进度不能冒充完整读取 |
| 3 | 仅删除明确不相关的 canvas/assets/comfy 写工具；读工具、未知类别和目标明确需要的能力保留 | 原权限与执行 schema 不变；没有按已完成任务反推或删除交付要求 |
| 4 | 首尾继续收紧为各 48 字；存在最新按需正文读取时，其它预览改为各 16 字，为最新整段留空间。旧反馈摘要 48 字，过程记录只留数量和首末 ID、最近两条完整消息；仅移出确定不相关的媒体/分组/编辑/导演专用目录，保留通用读取与未知能力；达到原32项上限时只展示实际可用的操作，不再广告无法追加的任务 schema 和未使用 Comfy 模板 | 用户原话/补答、全部未完成要求、当前问题、最近失败/交付拒绝、原预算与用量 |

`_momoContextView` 显示 level、压缩前字符数、每类省略条数/净减少的JSON请求字符数和读取方法（不是删除作品字数，元数据开销另计）；同类多级缩短合并计数，不把同一条重复计为多条。输入相同，结果完全相同；压缩不读时钟、随机数、文件或模型。旧记录摘要不能作为交付通过证据。

第四级另外使用自包含的`_momoCandidateView`共享所有候选共同的外壳/facts字段。每项原ID、正文定位和不同值仍保留，三个证据核验入口都会先完整展开。共有默认值被篡改后原包指纹拒绝，注入id/facts/text默认值直接拒绝；没有把摘要当作完整证据。

长正文通过既有 `goal.read_output` 读取，不扩展其参数协议：`taskId / attemptId / offset / length`，length 最多 8000；按 nextOffset 继续，结果 complete=false 时仍未读全。证据的正文标记必须由同一已完成 attempt、同一输出来源和精确长度/首尾重建；Host 发请求前、决定采用时、持久归档校验都执行该重建，随后继续原完整证据指纹和交付门。改写中段、错 attempt 或错输出来源仍拒绝。

最后一级仍超限才停止。普通中文 stopReason 说明成果已保留以及继续方式；`goalSupervisor.contextLimitDetails` 另存实际字数、60000 上限、压缩级别和前三大字段。旧 stopped/error 任务显式继续沿原入口重新压缩，不创建新目标，不重置预算、时间或历史调用。

## 压力与继续验证

数值以最终汇总 JSON 为准。所有调用均是隔离模型桩，不代表真实付费模型或本机媒体文件验收。

- `test-agent-goal-context-budget.mjs`：30 次实际 Supervisor 提交，每次 40 个任务、过程事件逐轮增加至 450 条；逐项断言原话、要求、问题、最新失败、交付拒绝、补答、预算完整，且确定性及输入不变。另测产品上限 32 正文任务＋4 次 8000 字读取回执：同时带真实 Host 模型/技能/63模板目录、当前完整工具目录和节点摘要，原 463429 字，压到 54836 字，有最新读取时第四级其它预览为16/16，最新8000字原样可见；独立断言原追加守卫仍拒绝第33项。
- 真实记录来源 `scripts/fixtures/agent-real-derived-run-layout.json`：夹具没有保存原 61890 字请求正文（存档 request.user 仅 211 字；夹具停止文本还记录了较早的 60177 字）。测试以原任务/派生证明/要求重建隔离宿主，用较长的旧拒绝 JSON 补足报告中的 **61890 字**，实际提交 **20225 字**；这不是声称对历史请求逐字还原。精简夹具缺节点输出，因此测试在内存补齐受控节点字段、重算对应输出来源；使用现有真实分区规划/物化/核验函数得到原图、放大、矢量三区，无“其他”组。完整 evidence v1 → 既有覆盖校验 → 原子完成 → 持久归档均通过。
- 长正文标记另有真实合同/原 raw/同稿审核的采用和归档回归，完成后改写原稿中段仍拒绝。未放宽正文单字段、请求、raw 或审核的现有长度限制。
- 围栏 complete 被拒后追加正常动作和新任务失败，最近交付拒绝原因仍保留；修复前已复现该原因完全消失。
- `test-agent-goal-context-resume.mjs`：真正执行 resume/Host/Supervisor，用同一提交的四个历史模块在内存作对照。基线重建请求 82397 字、模型桩 0 次，继续后仍停止；新实现约 11.5k 字、模型桩 1 次进入 wait。规划调用 6→7（累计调用 7→8）、轮数 4→5，任务/旧回执/原预算均不改。

新增真实Host读取全链：32份具备原raw、合同、同稿审核及当前节点的正文，实际读取8000＋1000字；三次模型桩请求分别55084、59670、53132字（还把上一说明加到合法2400字边界，说明只在视图摘要、原决定原文保留），最新完整片段逐字可见，随后complete和原归档核验通过。progressSummary承接上一步说明，较长时显示首尾、原长度和来源标记，原决定不改；它不参与候选来源或机械证据准入。

这里验证的是离线同源记录、语义分区、协议/交付覆盖、Host 预检和归档。真实图片/SVG 字节、原生界面以及真实模型的最后 complete，仍需主仓/沙箱外另跑授权验收；本轮没有读取夹具内的 AppData 资产路径。

## 十一项契约结论

历史依据通过 git log -S/-p 核对。`3292f9e8` 是一次大检查点，不据此虚构内部修改的精确先后。

| 测试 | 采用/依据 | 改动及直接结果 |
| --- | --- | --- |
| creative-scope | 保留原实现独立分段；3292f9e8，plan.ts composeAgentGoalPrompt | 原话段按长度逐字等于用户输入，独立规划后缀另核；补答、空格/换行、12000 边界及超限零落图均验，exit 0 |
| goal-asset-handle-observation | Host 自动刷新；3292f9e8，goalSupervisorHost.ts / assetHandleRecoveryHost.ts | 实跑旧句柄脱敏、同查询/同 ID/同来源刷新、保存后才用新句柄；同句柄或异源拒绝，46 项，exit 0 |
| goal-catalog-scope | 当前等价 schema；3292f9e8 范围过滤、948e1d76 分支合并 | 展开 refs/共享外壳/target-factor 后比较全部非注解约束；原执行 schema 和未知字段拒绝不变，183 项，exit 0 |
| script-review-priority | 当前优先级规则；3292f9e8，content.ts | 验原事实/硬约束、合同/专业参考优先级和同稿重建；无旧源码快照字面绑定，14 项，exit 0 |
| goal-production-loop | v1 拒绝旧 coverage；3292f9e8，goalSupervisor.ts；13ae4fbc goalCallable | 正向夹具用完整 evidence v1，保留拒绝旧 coverage 和提交内来源变化的负例，62 项，exit 0 |
| content-persistence | 保留显式字段范围，允许无保护任务续改自产物；runtime.ts / textRepairSources.ts | 补两次正常返工；新增用户手改/清空目标、手改下游的首写前拒绝并修 runtime.ts，exit 0；旧字段范围及 CAS 15/0、5/0 |
| nested-group-inputs | 版本化 layer-members-v1 是有意设计；3292f9e8，groupTraversal.ts | 合法组冻结/改模式重采用；伪标记/未知模式/画板/海报/运行/循环/越界继续拒绝，8/0，exit 0 |
| goal-context-continuation | 恢复小型可逆夹具；3292f9e8，goalContext.ts | 去除虚构历史 60938 字假设，保留无损展开/原记录及 Host 原 grammar，7/7，exit 0 |
| read-output-preflight | 保留严格读取参数和未派发证明；3292f9e8，goalPreflight.ts | 小夹具保留 accepted 决定、预算、unknown/停止锚点及变更拒绝，9/9，exit 0 |
| goal-model-context | 保留收紧元数据的既有保证；3292f9e8，goalModelContext.ts / Host | 小模型目录＋旧 scope JSON 对照，原价/能力/冻结身份、消息/transport/grammar 不变，9/9，exit 0 |
| task-disposition | 保留精确闭包及来源合同；3292f9e8、246b61ef、948e1d76，taskDisposition.ts | 两份 raw＋同稿审核作品、unknown 废分支和 peer 的最小夹具；42 个来源/污染/消费者/变化拒绝检查，exit 0 |

无测试退役，无降低门槛。各行基线失败、红测、原字段/断言、命令及最终 SHA 详见 `runtime-contracts/`、`host-contracts/`、`historical-fixtures/` 的 notes.md / results.json。七个新 JSON 均可移植，扫描未发现凭据、用户路径或内嵌大图。

额外受影响测试：context-size 将内部字段/字符数断言移至详细记录，同时新增普通中文说明与 60000/60001 硬边界；programmatic-delivery-evidence 同样保留超限零调用/零新回执及精确详细记录断言；goal-process-facts / goal-evidence-facts 的抽取测试仅补当前 parseDecision 的来源读取 helper import。缺历史夹具的项目如实记未执行，不算通过。

## 统一验收与基线对照

| 检查 | 退出码 | 实测结果 |
| --- | ---: | --- |
| Agent 全家族，离线 full/no-cache，12并发 | 1 | 最终254项：183通过、1预期失败、70失败、0缓存；源文件和既有证据均未被测试改动。初次冷跑180/1/73保留在first报告 |
| 初次73失败作基线对照 | — | 70项同基线失败（67缺输入、1缺原生目录快照、1URL错误掩盖缺输入、1CRLF工作树规范SHA差异），详见 baseline-comparison |
| 原3超时独立复验，原300000ms门槛 | 0 | 3/3；73.439s、66.773s、30.942s；没有把首次超时当通过 |
| 最终相关17项，含十一项、新压力/继续与字段保护/CAS | 0 | 17通过、0失败、0缓存；最后的目录满额压缩、原长度保留及SYSTEM预览说明也覆盖，sourceUnchanged=true |
| 新context-budget | 0 | 9/9；30轮实际提交22794–57828字；463429→54836；61890→20225；原长度及当前来源均保留 |
| 全入口bundle-check | 0 | 482通过、0失败、182未覆盖、78部分覆盖；只做静态链接，不算行为回归通过 |
| npx --no-install tsc --noEmit | 0 | 最终产品源代码无类型错误 |
| npm run build -- --configLoader runner --outDir work/build-cache/p19-goal/dist | 0 | 最终构建23.76秒；保留既有大chunk警告 |

因此未新增未解决的失败；全家族因现有70项输入/环境条件仍为退出1，不能写成整套通过。与本轮11项相关的旧预期失败全变成unexpected pass。汇总见 summary.json，分项见 agent-family-summary.json、focused-summary.json、timeout-summary.json、bundle-summary.json；完整驱动输出和大缓存仍在G盘work目录。

测试自身产物全部由MOMO_QA_EVIDENCE定向。完整家族已再次按最终的共享证据/按需读取实现冷跑；其后只补充了长操作说明在视图中的首尾摘要及SYSTEM解释，这一边界用真实Host的2400字合法上限反例先复现、修后通过，且最后17项、类型与构建全过；不再重复无影响的其它家族或整套回归。

共享登记 `scripts/qa/p18-integ-outside.json`、`p13-integ-policy.mjs` 未改。合并时应移除这十一项（若原有登记）的预期失败条目；已经通过但仍列作预期失败的，驱动会报告 unexpected pass。conversation-ui 归界面任务，本轮保持原失败登记。

## 剩余与清理

没有启动/重启 MOMO，没有真实 GPU、ComfyUI、OCR/Python、网络或付费模型验收。当前工作区缺少的其它 work 历史夹具不从 AppData 或其他项目补取；需主仓具备相应夹具后补跑。所需原生完整交付/付费模型最后 complete 由 Claude 在已有授权范围内补验。

一次历史夹具子任务的临时目录清理被自动策略拒绝，未绕过，`work/build-cache/p19-goal/historical-fixtures` 保留。其它构建缓存也按 G 盘约定保留。未进行提交或推送。

## 修改文件

- 产品：`src/core/agentRuntime/{goalContext,goalSupervisor,goalSupervisorHost,goalDeliveryProtocol,runtime}.ts`、`src/core/types.ts`。
- 测试：上表十一项；另修改 `test-agent-goal-context-size.mjs`、`test-agent-goal-evidence-facts.mjs`、`test-agent-goal-process-facts.mjs`、`test-agent-programmatic-delivery-evidence.mjs`；新增 `test-agent-goal-context-budget.mjs`、`test-agent-goal-context-resume.mjs`。
- 可移植夹具：`scripts/fixtures/agent-host-contract-{assets,catalog,review}.json`、`agent-task-disposition.json`、`goal-context-continuation.json`、`goal-model-context.json`、`goal-read-output-preflight.json`。
- 文档：本目录计划、README、汇总及分工证据；`docs/使用说明/MOMO自主创作-长任务继续.md`。

完整文件名及最终 SHA 见 summary.json；未修改文件以 Git diff 为准。

最终原限额重跑的三个超时项也在最后全家族中直接通过；70个最终失败的文件集合与独立基线对照完全一致，无新增失败。所有最终产品/测试SHA见summary.json。

## 审查修正：返工来源判定

本次 goalfix 沿用上一轮全部改动。普通返工原来只比较最后一次 done attempt，并套用了字段 patch 基底的准入规则，因而把合法历史采用稿误判为手改。现在 runtime.ts 直接复用 textRepairSources.ts 的 agentTextSourceFromLedger：当前正文必须与本任务一份真实完成稿逐字一致，且原请求、raw、作用域、字段修正父链都能重建；历史种类按该次冻结合同或原请求核对，不用后来纠正过的合同种类误拦旧正文。

这是来源核对，不是重新认定审核通过。普通返工不会清除已有字段范围；明确字段返工仍沿原 assertAgentTextRepairSource 准入。静态 prompt/note 的 acceptedStaticText 保持既有采用流程，不要求它伪造模型 attempt。手改、清空、无来源、伪 raw、错任务或断裂父链仍在首次回调/写入前拒绝；原 CAS、未知结果和执行中守卫不变。

test-agent-content-persistence.mjs 保留原手改目标、清空目标、手改下游及字段范围保护断言，新增历史整稿、字段修正后的父稿采用、修正稿采用的正例，以及 raw/作用域/父链篡改和采用后手改/清空的零写负例。test-agent-explanation-contract.mjs 原文件 SHA-256 前后相同，原样 46 项通过。没有修改或放宽既有行为断言。

为遵守工作区边界，仅修改三个测试的路径：script-narrative-review 的 fingerprint 导入改为当前工作区；goal-preflight 不再先探测兄弟工程；reused-asset-delivery 只读本地历史夹具。agent-test-support.mjs 与 test-agent-rework-cas.mjs 的函数提取宿主补入真实来源模块；使用原模块的 namespace 绑定，兼容私有依赖 Proxy，没有把来源校验换成桩或绕过断言。

搜索实际找到 23 个 Agent 入口直接引用 20261027-autonomy-native-acceptance，另有 test-negative-image-reconcile.mjs，共 24 个；不是约数 28。语义分区测试还需要 m1-native-state.json：在该历史目录内的 exit-diagnostic/frontend/work/agent-runs/20261102-m1-resume/fixtures 找到原副本，SHA-256 与测试固定值 9fca44be4d3ac838e4d19b8663d6bc7db67347a4df4c0cff89584fe4e652d4df 完全一致，原样复制到本工作区预期路径。未改原副本、固定 hash 或只读历史目录；该工作区夹具不提交。

| 检查 | 退出码 | 结果 |
| --- | ---: | --- |
| 原样 explanation-contract，修复前 | 1 | 稳定复现“真正剧本正常 rework”误拦；原有说明合同纠正和 CAS 前项均已通过 |
| 新历史采用回归，修复前 | 1 | 在采用历史整稿的第一项正例失败 |
| 首轮 39 项 Agent 批次 | 1 | 36 项通过；另 3 项为两处提取宿主动态依赖未链接、一个 M1 夹具路径缺失；驱动另含 tsc/build 均为 0，故原报告 passed=38/failed=3 |
| 三项定向复验 | 0 | rework-cas 5/5；rework-scope-preservation 15/15；semantic-work-sections 34/34 |
| 历史引用 24 项，逐项最后一次执行 | 逐项 0 | 23 Agent + 1 negative；全部执行，无跳过/缓存/预期失败 |
| 上一轮相关 17 项，逐项最后一次执行 | 逐项 0 | 与历史 23 项重叠 catalog-scope，合并为 39 Agent + 1 negative |
| 共享提取宿主全部 7 个使用方 | 逐项 0 | 额外 6 项加 scope-preservation；先发现 Proxy 未识别私有绑定，改为原依赖 namespace 后七项复验均过 |
| 最终合并结果 | 逐项 0 | 46 个不同测试全部通过；复用同一产品源码的首轮未受影响结果，加定向复验，不冒称首轮驱动退出 0 |
| npx --no-install tsc --noEmit | 0 | 产品源码类型检查通过 |
| npm run build -- --configLoader runner --outDir work/build-cache/p19-goalfix/dist | 0 | Vite 28.20 秒；动态/静态引用及大 chunk 提示不影响出包 |

QA 端口范围 1920–1939，临时、证据和构建全部位于本工作区 G 盘。首轮 full/no-cache 最大并发 12，142.942 秒，productUnchanged=true、oldEvidenceChanges=[]。产品源码在类型/构建、首轮批次与定向复验之间未再修改；后续只修测试模块链接及恢复本地原样夹具。全部七个共享宿主使用方在最后的 namespace 版本复验。

本轮改动文件：src/core/agentRuntime/runtime.ts；scripts/test-agent-content-persistence.mjs；scripts/qa/agent-test-support.mjs；scripts/test-agent-rework-cas.mjs；scripts/test-agent-script-narrative-review.mjs；scripts/test-agent-goal-preflight.mjs；scripts/test-agent-reused-asset-delivery.mjs；docs/使用说明/MOMO自主创作-长任务继续.md；本 README 和 ../goalfix/ 下的汇总及日志。

界面无变化：修正既有返工入口的错误拒绝，原状态、保护提示和操作入口继续使用，因此未增加三主题/窄窗口截图。使用说明已补充历史版本及局部修正稿可继续返工。

汇总、逐项退出码、最终源码/测试 SHA、首轮失败与复验日志见 [goalfix/summary.json](../goalfix/summary.json)。不新增预期失败或排除登记，两个共享登记文件未改；旧十一项 unexpected pass 仍按上一节交主仓集中清理。没有跑整套回归、Agent 全家族、bundle-check、原生 GUI 或真实 GPU/ComfyUI/OCR/网络/付费模型；未改 Rust，未启动/重启 MOMO，未提交或推送。主仓合入后按原门禁复跑 Agent 全家族。

清理：自动审批策略拒绝清空 work/build-cache/p19-goalfix，返回 blocked by policy，未提供更具体原因；命令未启动，释放空间 0。未换工具或命令绕过，构建产物、缓存与临时证据保留。可移交的汇总与日志已另存 ../goalfix/。
