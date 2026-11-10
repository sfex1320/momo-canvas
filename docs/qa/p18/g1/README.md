# P18-G1：Agent 派生能力接入

已接入 `enhanceLocal` 与 `vectorize`，沿用原持久 DAG、固定节点 ID、严格单步执行、未知防重和成功任务复用。基线 `9410a9e`；本轮由 Codex 本人实施，未派发 Agent、未提交或推送、未修改 Rust、未启动 MOMO、未发真实模型请求。没有单独的 p18-common.md 或 CLAUDE.md，通用约定按任务附文执行。

## 实现与边界

- 采用新的 plan `kind`，与既有六类任务共用落图、预算、次数、并发、取消和恢复机制，不另造 goalCallable 执行账本。派生回执是真实 DAG attempt，`toolReceiptIds` 留空，不伪造工具调用。
- 放大开放免费 `local`、`vector` 和受条件约束的 `seedvr`；`model` 付费重绘拒绝。当前节点没有 `hybrid`，未另造实现。字段严格白名单；目标/倍率互斥，实际源尺寸、长边32768、2.68亿像素及原24GB内存安全门继续生效。
- SeedVR2 只读核对用户配置的本机 ComfyUI `/system_stats`、`/queue`：在线、队列空闲、正的可用GPU显存；规划和执行提交前均检查。不启动服务、清队列或请求生成来探活。
- 内容类型沿原节点 `auto/photo/illustration/poster/portrait`；当前没有 `line-art` 内容类型，线稿可用矢量放大或 `vectorize.preset=line-art`。矢量计划开放颜色数、精度、碎片过滤、层级、几何图元与质量档，默认balanced。
- `runEnhanceLocal`、`runVectorize` 函数体与基线相同，已按AST独立比较。只扩公共严格调度入口，等待原放大资产收录后复用同一资产，矢量结果补登记。未修改节点组件、现有参数位置或原生产门槛。
- 本地检查读取真实字节、SHA-256、实际解码尺寸，核对目标、原生产门禁/回评、方式退回、SVG正文和对象数。警告、未回评、方式退回、无法解码均不能交付。解码失败的负面检查也保存到原attempt，不能丢成未知。
- `derived` 回执绑定run/board/task/node/attempt、输入/输出指纹、来源任务/节点、资产版本及检查；既有回执不可改写。“放大到4K”“矢量化”等交付行可采用derived候选，S3仍验证真实文件和版本，生命周期使用 `local-evidence`，视觉审核模型调用0。
- 成功重入零重跑、零新节点；提交后中断仍为unknown，不自动重提。明确采用时只核对原文件并登记同源资产，不调用原runner。落图意图中断沿现有“核对固定节点”流程处理。
- 总控观察、schema和简短提示增加两类任务；运行卡片显示记录尺寸、PNG/SVG缩略图及定位。守卫检查14个RUNNABLE_KINDS、16个主要编辑动作，均须可规划或有逐项排除理由。

## 修改文件

生产文件24个：

- `src/core/types.ts`、`src/core/runner.ts`、新增 `src/core/canvasTask/derivedRunner.ts`。
- `src/core/agentRuntime/{plan,bridge,models,runtime,scheduler,store}.ts`。
- 新增 `src/core/agentRuntime/{derivedTask,derivedAvailability,derivedPlanContext,derivedQuality,derivedOutputHost,derivedLifecycle,capabilityCoverage}.ts`。
- `src/core/agentRuntime/{goalPlan,goalDeliveryEvidence,goalDeliveryProtocol,goalLifecycleHost,goalSupervisor}.ts`。
- `src/modules/agent/{AgentRunFeed.tsx,agentRunPresentation.ts,autonomous.css}`。

新增测试：`scripts/test-agent-{derived-plan,derived-availability,derived-runner,derived-output-host,derived-evidence,capability-coverage}.mjs`。文档：`docs/使用说明/Agent本地派生能力.md`、本README、[测试明细](测试明细.md)。完整路径与源码SHA-256见 `source-checks.json`。

G2可能重叠位置：`goalSupervisor.ts` 顶部import、`agentGoalObservation.derivedTaskKinds`、SYSTEM中能力/候选说明；`agentRunPresentation.ts` 的独立derived结果分支和候选类型。未改wait.options去重、旧版作废标注、`semanticCanvasLayout.ts`、`workbenchTools.ts`。

## 验证结果

| 检查 | 退出码/实测 |
|---|---|
| 新增规划测试 | 0，43项；含拒绝边界、实际落图、固定ID、重复落图不建副本 |
| 新增SeedVR2预检 | 0，16项，HTTP均为桩 |
| 新增严格runner适配 | 0，22项；原执行边界为回调，未运行GPU/原生生成 |
| 新增输出核验/核对采用 | 0，11项；文件运输、解码端口隔离 |
| 新增证据、complete、S3、feed、调度及恢复 | 0，60项；实际调度/协议/存储校验/生命周期宿主，模型调用0 |
| 能力覆盖守卫 | 0，14类可运行节点、16个编辑动作全部登记 |
| 指定相关Agent批次（含新增6项） | 67项：12个退出0，27个退出1，28个未执行 |
| 追加调度/存储/画布测试 | 12项：6个退出0，3个退出1，3个未执行 |
| `npx tsc --noEmit` 等价本地tsc入口 | 0；最终代码复验，44.6秒 |
| `npm run build -- --configLoader runner --outDir work/build-cache/p18-g1/dist` | 0；最终代码复验，74.4秒，1251模块 |
| `node scripts/run-p13-integ.mjs --bundle-check` | 0；154 passed、0 failed、22 unsupported，passed中12项另有partial；2446秒 |
| `git diff --check` / 原派生runner函数体比较 | 0 / 两个函数体均与基线相同 |
| 三主题/窄窗口组件截图 | **未完成**：隔离Chrome子进程访问被拒绝（-1073741790），反复退出后GPU FATAL；卡在Page.enable，无截图。未绕过限制 |

bundle-check仅还原并链接静态入口，未执行整套产品回归、GPU、ComfyUI、OCR/Python或模型；最后的失败解码回执格式调整未改变导入/导出接口，最终新增测试、tsc、build已复验。unsupported/partial没有计为业务测试通过。

旧测试原文件均未改。合计79项中18通过、30失败、31未执行。31项脚本固定引用本工作区以外主仓/历史证据，按范围未执行；封装值77只是未执行标记，非原脚本退出码。逐项结果见[测试明细](测试明细.md)、`test-matrix.json`、`logs/`。

30项失败包括缺失20261025/20261027及work/context历史夹具、旧.md?raw loader、ESM无扩展名解析、旧AST/模块桩缺导出，以及旧观察/总控断言。补齐旧测试必需的G盘输出参数后：会员准入测试通过；首prompt保留测试确实缺 `20261025-authorized-real-acceptance/p0/actual-result.json`。旧canvas runner测试blocked≠done已独立重放定位为 `useBoard.subscribe is not a function`，见 `canvas-runner-diagnostic.json`。仍需Claude对照主仓基线，未宣称全部是基线失败。

可复跑隔离封装在 `harness/`，TEMP/TMP/TMPDIR和构建输出均为本工作区G盘，QA端口1880–1889。仓库.gitignore忽略机器JSON、日志与脚本副本，它们保留在本证据目录；本轮未写index，合并方可按仓库规则显式收录汇总。证据约2.45MiB，小于20MB。

已删除本轮 `work/build-cache/p18-g1` 和两个旧测试生成的临时host文件，释放37,021,886字节（35.3MiB）；删除前链接点为0，只读node_modules条目数27→27。保留工作区本体、提供的20261103恢复材料、真实夹具和共享缓存；详见 `cleanup.json`。

## 建议主仓真实验收（最多三个目标）

1. **“从资产库复用一张少色插画，免费本地放大到4K，再生成智能矢量；按原图、放大、矢量分区排版。”** 选择主体简单、原矢量回评能通过的真实图。预计规划/总控约4–8次模型调用（仅预估，受原maxCalls约束，不扩预算），生图/视频0、视觉审核0；本地派生2次、各estimatedCost=0；assets.search/reuse各1次、arrange preview/apply各1次，实际纠正次数如实记账。预期新增1张长边3840的PNG、1个SVG；原图不动。核对实际宽高/门禁/无退回、SVG非零对象/回评、资产SHA/attempt一致；两条交付行分别选derived候选为supported，S3模型为local-evidence。
2. **“把当前图片按2倍免费本地放大，并定位结果。”** 首次本地派生1次；成功后重载继续同一目标，新增native调用/节点/资产/attempt应均为0，模型只有正常续决策。测试副本再模拟提交前/后中断：前者沿原待执行状态继续，后者unknown保留、零自动重提。明确采用时仅核对原文件与同一attempt，费用0、runner调用0；手改目标、源图、文件或资产归属应拒绝旧证据。
3. 可选 **“使用SeedVR2把当前图片放大到4K。”** 先让用户配置的ComfyUI离线或队列忙：预期规划拒绝并显示原因，native提交0，不启动/清理服务、不降级。仅主仓确认GPU和空闲队列后验正向；若原runner“已改用本地”，保留真实结果和报告，交付保持待核对。另用隔离计划输入 `engine:model` 验立即拒绝，真实付费请求必须为0。

上述真实目标、GPU/ComfyUI、原生桌面、三主题及窄窗口截图均未在本工作区执行。合并后需主仓基线对照及共享文件集成回归。
