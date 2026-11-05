# R2 后台运行窗口、完成提示与结果跳转

2026-11-03，主仓直接实施。保留 R1/R1b、L1、A1、U2 及用户未提交改动；无委派、嵌套 Agent、提交、推送、分支、worktree、Rust 修改、桌面启动/重启。沿用 `http://[::1]:1430` QA Vite，没有停止它。构建、临时文件、浏览器会话及日志均在 G 盘；TEMP/TMP/TMPDIR 明确为本项目 `work/build-cache/tmp`，继承的 npm 缓存为 `G:/CodexData/cache/npm`。

## 修改前复现与根因

先在修改前运行 `node scripts/qa/run-window-baseline.mjs`，exit=0。它验证并记录缺陷，不将缺陷当成通过的产品行为。见 [原始结果](baseline/results.json)、[运行中](baseline/running.png)、[完成后从原节点重开](baseline/completed-reopen.png)。

| 用户路径 | 修改前事实 | 根因与修复位置 |
| --- | --- | --- |
| 打开平面稿→生成→收起→切画布→运行窗口→点击重开 | 条目出现，切回原画布并接回原进度；本轮没有复现“运行中条目/重开完全缺失” | 原 `beginTask` 已登记 planar；没有把无法复现的部分编造为新缺陷。最终专项继续验证原开始时间不变。 |
| 后台完成→提示→查看 | `tasks={}`，无 toast，按钮消失 | `runControl.endTask` 原来仅删除任务，`RunningNodes` 只读在途字典。现在保留终态，统一聚合通知，最近完成可以再次导航。 |
| 完成后从原节点重新打开平面面板 | 结果预览图片数为 0 | `PlanarSheetPanel` 原来仅用当前节点自身 `planarSheet` 初始化 `draft`。实际结果是 `generatePlanarSheet` 新建的图片节点；空闲重挂载按 R1b 重置视图后丢失关联。现在按原 `sourceNodeId` 从原画布找回最新真实总稿；从旧结果节点继续生成后也使用最新稿。 |
| 部分直接命令绕过 RUNNERS | 电商分阶段、单片重绘、角色单项补图、分镜完善等直接调用 core，不能仅靠 RUNNERS 盘点 | 现在由 `registeredNodeCommand` 包住直接入口；已有 RUNNERS 任务时复用，不新增模型请求。导演台后处理/高清、配音、拆分/精炼、剪辑工程导出等也补入统一登记。 |
| 精细蒙版后台完成后直接看结果 | 最终审查补测：重放旧 `onReopen` 接线，完成后只能打开父面板，未采用结果不显示 | 旧回调更新已卸载父会话；现在按节点/图层/来源图发送一次重开请求，新父面板从权威草稿选中同一图层，再打开原计算会话。最近完成仅保存数字 sessionId，使候选随最近30条保留，不把大图塞入任务元数据。见 [修改前接线复现](precision-before/results.json)、[最终接回结果](precision-after/results.json)。 |

源码行号索引见 [source-locations.txt](source-locations.txt)，逐文件改动见 [changed-files.txt](changed-files.txt)。

## 行为合同

- 统一来源仍是 `runControl`。节点命令冻结 nodeId、boardId、kind、标题；`boardStore.configureRunTaskContext` 解析画布名称和导演 projectId，忽略可选参数里的 `undefined`，不会抹掉已解析归属。无节点的命令显式呈现“全局任务”。
- 在途列表仍按原画布＋节点合并；最近完成保留本次应用会话最近 **30** 条，包含成功/失败、画布、耗时和错误摘要。查看一条只清该条的未读；全部已看且无在途任务时入口隐藏，符合 R1 空闲隐藏。
- 单项完成提示提供“查看”；多项提示的“查看”打开运行窗口供逐项查看。失败由现有 `pushError` 写报错中心，旧的同任务提示被合并为带查看的同一通知。取消不记录成功，也不弹完成/失败通知。
- 同节点的面板、引擎和 Worker 是同一条命令，最后一个持有者结束后发布一次终态；子步骤错误不会被父 `finally` 覆盖。650ms 内结束的独立命令合并一条通知。`runAllFlows`、多模型/提示词/参考图/连拍的显式批次等到整批结束；导演台同一节点的父批次及子动作共同持有命令，批内错误仍逐条进报错中心，通知只汇总一次。
- 当前正打开对应二级界面时，完成仍进入最近完成，视为已查看，不另弹完成提示。候选、蒙版、质量门槛和原输入/CAS/预算守卫保留。
- 精细蒙版单独判断子界面是否正在显示；只开着快速拆件/海报父界面不等于已经看见该计算结果。跨空闲重建后按当前权威图层及原来源图核对，来源已变不打开旧结果。候选会话由最近完成引用保留，另保留24个普通闲置视图。
- 点击在途、通知或最近完成统一走 `uiStore.navigateRun`：原画布→选中定位节点→相应二级界面。无独立二级界面的生成/ComfyUI/多角度等定位选中后显示原节点参数；不虚构新面板。
- 无节点的助手规划/语音整理打开创作助手，Skill 分型打开 Skill 管理器，报错分析打开报错中心，ComfyUI 启动/ASR 安装/部件模型安装校验回到相应设置。脱离画布的项目任务回原任务中心。没有独立终止协议的命令不新建虚假的原生取消能力。

## 全局长任务盘点

N/B＝原 nodeId/boardId，K/T＝kind/标题。表中“统一终态”均指成功一次提示、失败摘要＋报错中心、查看导航和最近完成；用户取消静默。含二级界面的 8 类均有 `navigateRun` reopen 映射。

| 入口/命令 | 登记路径与 N/B、K/T | 导航与界面/进度接回 | 完成/失败 |
| --- | --- | --- | --- |
| 普通生图/生视频 | RUNNERS→gatedFlight；显式 N/B，K/T 由节点解析 | 定位选中，节点结果和参数 | 统一终态 |
| ComfyUI 节点/助手触发 ComfyUI | 同上；模板/分支不另建重复任务 | 定位节点，原参数/输出/进度 | 统一终态 |
| LLM 文本、画布对话 | RUNNERS 或 registeredNodeCommand | 定位节点，原文本/对话 | 统一终态 |
| 本地超分、旧智能矢量 | RUNNERS；原生事件是子步骤 | 定位原节点，原结果 | 统一终态 |
| 多角度、打光 | RUNNERS；统一模型请求不变 | 定位节点，球控/参数即原界面 | 统一终态 |
| 角色卡全生成/单项重生成/补一张 | RUNNERS＋直接入口登记 | 定位角色卡和原交付项 | 统一终态 |
| 电商分析/整批生成/单片重绘/拼接 | RUNNERS＋直接入口登记 | 定位电商节点，原切片稿/结果 | 统一终态 |
| 分镜完善/分镜拆分 | RUNNERS＋直接入口登记 | 定位原分镜节点 | 统一终态 |
| 音频生成、视频配音 | RUNNERS | 定位原节点，原音频/视频结果 | 统一终态 |
| 多模型对比、批量提示词、批量参考图 | 子节点 RUNNERS＋batchNodes | 各子节点可定位 | 整批合并提示 |
| 首尾帧连拍/拼接 | 原图命令＋子视频批次 | 原图及子节点可定位；渲染为内部步骤 | 整批合并提示 |
| runAllFlows | 每节点原归属＋显式批次 | 各节点可定位 | 整批合并提示 |
| 助手创建画布图片/视频 | agentEngine 显式 N/B；与原信号组合 | 真实生成节点，不跳到虚拟占位 | 统一终态 |
| 助手规划/对话/自主目标调度 | 全局 assistant；K/T 为命令名称 | 打开创作助手，原运行/对话账本 | 统一终态；当前可见省略提示 |
| 自主正文审核 | task.nodeId/run.boardId | 定位正文节点 | 统一终态 |
| Photoshop 桥 Worker/画布方案执行 | canvasTask 的 jobCenter 投影＋真实分支 runner | 原来源节点及真实生成节点；不是轮询一条任务 | 投影 paused 静默取消，failed/unknown 为失败 |
| 节点裁剪/宫格切分/拆组/标记 | mediaCommand；显式 N/B | media editor＋原 mode，接回图上编辑 | 统一终态 |
| 局部重绘/扩图 | mediaCommand＋mediaMode | 原蒙版/提示词，结果仍原位写回 | 统一终态 |
| 模型高清/尺寸调整/元素重绘/改字 | mediaCommand＋editView | 原节点弹卡，当前主图即结果 | 统一终态 |
| 关键词抠图 | cutout；N/B/edit=cutout | 重开抠图卡，保留未采用候选 | 统一终态 |
| 精细蒙版 | precision；N/B＋父 editor＋reopen | 父面板和精修候选接回 | 统一终态 |
| 元素快速拆件识别/提取/清底/重绘/失败补跑/下载 | quick 面板＋quickElements 引擎 | quick；同一草稿/逐件状态接回 | 部分失败汇总；只发布一条命令终态 |
| 海报 OCR/拆分/修补/排字/复检/导出/视觉规划 | poster 面板＋pipeline | poster；原草稿和候选接回 | 统一终态 |
| 智能合成场景识别/单面校准/背景融合/输出 | runtime/fusion 显式 N/B/scene | 直接打开原合成编辑器，原进度/结果 | 统一终态；实时预览不逐帧弹通知 |
| 矢量重建/结构观察/参考拟合 | vector runner＋面板 action | vector；同一个 Worker/开始时间/权威草稿 | 统一终态；权威失败不会误记成功 |
| 矢量部件调节/保存/手动编辑 | vector-adjust/save/manual | vector；候选/在途调节状态 | 统一终态 |
| 矢量导出/应用/撤销 | vector action；旧节点导出只定位原节点 | 直接打开已有矢量面板；旧节点不误跳新面板 | 统一终态；原生转换取消边界不扩张 |
| 平面总稿 | planarSheet 显式 ownerId/origin/planar | 原入口、在途进度和最新真实总稿 | 统一终态；拒绝生成静默取消 |
| 旧元素识别/elementSplit/elementFlat | 显式原图 N/B，含逐件进度 | 兼容 core API 无现役独立二级界面，仅定位 | 统一终态；不重新开放旧工作台 |
| 图层组合成/PSD/TIFF 导出、尺寸画板导出 | 组节点 N/B | 定位原组；原文件交付 | 统一终态；取消保存对话框静默 |
| 导演台批量生成/补缺/重跑 | jobCenter→原 director N/B，projectId | director；原工位/片段/账本 | 批内错误逐条记录，通知合并 |
| 导演台单段/批量后处理、批量高清 | trackRunCommand，projectId/segmentId | director；原工位，派生 Take | 同节点父子合并 |
| 导演台制图、AI 导演、视觉审片 | 原 jobCenter | director；原工位/片段 | 统一终态 |
| MV 音乐分析/区间生成/成片 | 原 jobCenter | director；原 MV 工位 | 统一终态；同节点并发合并 |
| 后期渲染/正式交付/质量探测/剪辑工程导出 | jobCenter 或 project 登记；媒体 probe/render 是子步骤 | director；原后期工位/交付 | 统一终态 |
| 导演台配音/对白时长调整/视频配音检查 | project 登记；AudioSetup 外层会话 | director；原音轨/片段，busy 接回 | 统一终态 |
| 提取微参考/音视频参考/局部修订/取回原任务 | jobCenter 或 AudioSetup | director；原工位/片段/候选 | 统一终态 |
| 剧本拆分/精读/Skill 精炼/中文审阅/分段翻译 | 新 project 登记或既有 jobCenter | director；原工位；结果写原项目 | 批量合并提示 |
| 素材识图填写/3D AI 布景/3D 动态预演 | project 登记或 jobCenter | director；原素材/3D 工位；在途输入/busy 接回 | 统一终态；StageEngine 生命周期未重构 |
| H3 项目包/双语归档 | 原 jobCenter | director；原项目任务中心 | 统一终态 |
| 提示词 AI 工具/Skill 文本处理 | llmTextTransform 登记；有选中节点取 N/B | 定位原节点；无节点为全局助手 | 统一终态 |
| AI 布线/参考图方案 | 全局 assistant（节点尚未创建） | 打开原创作助手 | 统一终态 |
| Skill 分型/语音整理/报错分析 | 全局 skills/assistant/errors | 原管理器/草稿/报错中心 | 统一终态 |
| ComfyUI 启动、ASR 模型安装、部件模型安装/完整校验 | 全局 comfy/asr/vectorParts | 原设置，真实在途进度/原生取消联动 | 统一终态 |

完整扫描结果不是仅搜索二级界面：

- [long-task-inventory.json](long-task-inventory.json)：执行 API、并发闸、jobCenter、原生命令、Worker 及任务账本的逐调用位置。
- [async-inventory.json](async-inventory.json)：全 src 的异步函数/回调逐入口索引，包含短 IO 和基础设施，避免仅靠已知 API 名称漏掉新入口。
- [module-audit.md](module-audit.md)：每个命中模块的登记/继承关系及排除依据。
- 排除独立完成通知的项目：缩略图/尺寸/拖拽预览缓存、纯集合校验、MCP 连接会话、自动心跳/目录监控、持久回执核对、持续语音通话内部每句 ASR/TTS。它们不是独立提交的后台创作命令；离散语音整理、配音已登记。历史 `ProductionPanel` 属于无生产入口的旧 DesignTools，不重新开放旧工作台。

## 自动检查与浏览器证据

`test-run-window.mjs` 执行真实 runControl：终态/查看、代际、显式取消、嵌套错误、当前可见界面、慢批次合并、普通同轮合并、30 条上限、权威失败与 undefined 合并。

`test-run-task-coverage.mjs` 用 TypeScript AST 枚举全部异步入口和已知长任务执行点/任务账本。新增入口、执行 API 调用或 Worker/账本会与审查清单不一致而失败；所有 beginTask/trackRunCommand 必须有归属合同，节点须附原画布；RUNNERS 每项须 gated；8 种 RunEditor 都须有重开映射。不是仅检查已有 beginTask 的数量。

`qa/run-window.mjs` 还把每个实际 beginTask 表达式的参数用代表性原节点/项目执行到真实 boardStore 桥接器，断言 N/B、K/T 及 editor，记录 [ownership-results.json](ownership-results.json)。这是代表性上下文的自动检查，不冒充每个真实后端均已验收。

专项 [browser-results.json](browser-results.json) 覆盖：平面稿（重点）、矢量、快速拆件、海报视觉规划、智能合成、局部重绘、多角度、打光、普通生图、ComfyUI；每项启动→收起/切板→列表→跳回→接回→完成提示查看→结果→最近完成再次查看。另含失败一条红通知、显式取消静默、真实 runAllFlows 两节点批量合并、当前可见面板不另提示。

补充 `qa/run-window-precision.mjs` 对比旧/新接线：真实父子面板、runControl、空闲重建与未采用结果；仅本地生产计算协议使用可控桩。修改前接线复现缺失，修改后进度/开始时间及完成结果均接回；[结果截图](precision-after/completed-result.png)。

模型/ComfyUI 外部 HTTP 为隔离响应；矢量 Worker、浏览器合成、真实组件、真实 store 和导航实际执行。海报使用视觉规划路径，未冒充原生 OCR。三主题截图重放同一个已实际完成的隔离批次所产生的原始通知对象，运行项仍是真实在途请求；不伪造成功状态。

| 主题 | 1024 | 1280 | 1440 |
| --- | --- | --- | --- |
| 云白 | [窗口](running-recent-light-1024.png) / [通知](completion-toast-light-1024.png) | [窗口](running-recent-light-1280.png) / [通知](completion-toast-light-1280.png) | [窗口](running-recent-light-1440.png) / [通知](completion-toast-light-1440.png) |
| 深空蓝 | [窗口](running-recent-dark-1024.png) / [通知](completion-toast-dark-1024.png) | [窗口](running-recent-dark-1280.png) / [通知](completion-toast-dark-1280.png) | [窗口](running-recent-dark-1440.png) / [通知](completion-toast-dark-1440.png) |
| 深邃黑 | [窗口](running-recent-black-1024.png) / [通知](completion-toast-black-1024.png) | [窗口](running-recent-black-1280.png) / [通知](completion-toast-black-1280.png) | [窗口](running-recent-black-1440.png) / [通知](completion-toast-black-1440.png) |

## 回归结果

最终全量运行：61 条，54 条 exit=0、7 条 exit=1；源码开始/结束 SHA-256 完全相同。补充9条相关测试（含1条重复），合并去重后 **69 条命令：55 条 exit=0、2条已知旧断言 exit=1、12 条原有测试宿主阻断 exit=1**。必跑清单、U2新增有断言组成项、15条最终浏览器脚本均 exit=0。没有将跳过/阻断计为通过。

原始记录：[final-test-results.json](final-test-results.json)、[supplemental-test-results.json](supplemental-test-results.json)。完整命令均在同一最终源码执行；浏览器环境 `MOMO_QA_PORT=1430`。`test-quick-elements-runtime` 的 URL 为完整 QA 页面地址。U2 的调度器不重复启动，执行其全部有断言组成项及新增场景规则测试。

| 命令 | 退出码 | 结果 | 日志 |
| --- | ---: | --- | --- |
| `npx tsc --noEmit` | 0 | 通过 | [日志](../../../work/build-cache/run-window/final/final-01-npx_tsc_--noEmit.log) |
| `npm run build` | 0 | 通过 | [日志](../../../work/build-cache/run-window/final/final-02-npm_run_build.log) |
| `node scripts/test-run-window.mjs` | 0 | 通过 | [日志](../../../work/build-cache/run-window/final/final-03-scripts_test-run-window_mjs.log) |
| `node scripts/test-run-task-coverage.mjs` | 0 | 通过 | [日志](../../../work/build-cache/run-window/final/final-04-scripts_test-run-task-coverage_mjs.log) |
| `node scripts/test-background-run.mjs` | 0 | 通过 | [日志](../../../work/build-cache/run-window/final/final-05-scripts_test-background-run_mjs.log) |
| `node scripts/test-background-stage.mjs` | 0 | 通过 | [日志](../../../work/build-cache/run-window/final/final-06-scripts_test-background-stage_mjs.log) |
| `node scripts/test-hotkeys.mjs` | 0 | 通过 | [日志](../../../work/build-cache/run-window/final/final-07-scripts_test-hotkeys_mjs.log) |
| `node scripts/test-quick-elements.mjs` | 0 | 通过 | [日志](../../../work/build-cache/run-window/final/final-08-scripts_test-quick-elements_mjs.log) |
| `node scripts/test-poster-pipeline.mjs` | 0 | 通过 | [日志](../../../work/build-cache/run-window/final/final-09-scripts_test-poster-pipeline_mjs.log) |
| `node scripts/test-scene-runtime.mjs` | 0 | 通过 | [日志](../../../work/build-cache/run-window/final/final-10-scripts_test-scene-runtime_mjs.log) |
| `node scripts/test-scene-runner.mjs` | 0 | 通过 | [日志](../../../work/build-cache/run-window/final/final-11-scripts_test-scene-runner_mjs.log) |
| `node scripts/test-director-visual-review.mjs` | 0 | 通过 | [日志](../../../work/build-cache/run-window/final/final-12-scripts_test-director-visual-review_mjs.log) |
| `node scripts/test-director-budget-freeze.mjs` | 0 | 通过 | [日志](../../../work/build-cache/run-window/final/final-13-scripts_test-director-budget-freeze_mjs.log) |
| `node scripts/test-comfy-execution.mjs` | 0 | 通过 | [日志](../../../work/build-cache/run-window/final/final-14-scripts_test-comfy-execution_mjs.log) |
| `node scripts/test-codex-generation-confirm.mjs` | 0 | 通过 | [日志](../../../work/build-cache/run-window/final/final-15-scripts_test-codex-generation-confirm_mjs.log) |
| `node scripts/test-agent-routing.mjs` | 0 | 通过 | [日志](../../../work/build-cache/run-window/final/final-16-scripts_test-agent-routing_mjs.log) |
| `node scripts/test-quick-elements-runtime.mjs` | 0 | 通过 | [日志](../../../work/build-cache/run-window/final/final-17-scripts_test-quick-elements-runtime_mjs.log) |
| `node scripts/test-vector-parts-status.mjs` | 0 | 通过 | [日志](../../../work/build-cache/run-window/final/final-18-scripts_test-vector-parts-status_mjs.log) |
| `node scripts/test-local-asr.mjs` | 0 | 通过 | [日志](../../../work/build-cache/run-window/final/final-19-scripts_test-local-asr_mjs.log) |
| `node scripts/test-canvas-task-execution.mjs` | 0 | 通过 | [日志](../../../work/build-cache/run-window/final/final-20-scripts_test-canvas-task-execution_mjs.log) |
| `node scripts/test-agent-content-persistence.mjs` | 1 | 原有宿主阻断，未通过 | [日志](../../../work/build-cache/run-window/final/final-21-scripts_test-agent-content-persistence_mjs.log) |
| `node scripts/test-agent-content-scheduler.mjs` | 1 | 原有宿主阻断，未通过 | [日志](../../../work/build-cache/run-window/final/final-22-scripts_test-agent-content-scheduler_mjs.log) |
| `node scripts/test-agent-goal-supervisor.mjs` | 1 | 原有宿主阻断，未通过 | [日志](../../../work/build-cache/run-window/final/final-23-scripts_test-agent-goal-supervisor_mjs.log) |
| `node scripts/test-agent-goal-integration.mjs` | 1 | 原有宿主阻断，未通过 | [日志](../../../work/build-cache/run-window/final/final-24-scripts_test-agent-goal-integration_mjs.log) |
| `node scripts/test-agent-film-post-audio-confirmation.mjs` | 1 | 原有宿主阻断，未通过 | [日志](../../../work/build-cache/run-window/final/final-25-scripts_test-agent-film-post-audio-confirmation_mjs.log) |
| `node scripts/test-director-persistence.mjs` | 1 | 已知旧断言失败 | [日志](../../../work/build-cache/run-window/final/final-26-scripts_test-director-persistence_mjs.log) |
| `node scripts/test-director-prompt-persistence.mjs` | 1 | 已知旧断言失败 | [日志](../../../work/build-cache/run-window/final/final-27-scripts_test-director-prompt-persistence_mjs.log) |
| `node scripts/test-scene-background.mjs` | 0 | 通过 | [日志](../../../work/build-cache/run-window/final/final-28-scripts_test-scene-background_mjs.log) |
| `node scripts/test-scene-calibration.mjs` | 0 | 通过 | [日志](../../../work/build-cache/run-window/final/final-29-scripts_test-scene-calibration_mjs.log) |
| `node scripts/test-scene-continuity.mjs` | 0 | 通过 | [日志](../../../work/build-cache/run-window/final/final-30-scripts_test-scene-continuity_mjs.log) |
| `node scripts/test-scene-drop.mjs` | 0 | 通过 | [日志](../../../work/build-cache/run-window/final/final-31-scripts_test-scene-drop_mjs.log) |
| `node scripts/test-scene-editing.mjs` | 0 | 通过 | [日志](../../../work/build-cache/run-window/final/final-32-scripts_test-scene-editing_mjs.log) |
| `node scripts/test-scene-fusion-prompt.mjs` | 0 | 通过 | [日志](../../../work/build-cache/run-window/final/final-33-scripts_test-scene-fusion-prompt_mjs.log) |
| `node scripts/test-scene-geometry.mjs` | 0 | 通过 | [日志](../../../work/build-cache/run-window/final/final-34-scripts_test-scene-geometry_mjs.log) |
| `node scripts/test-scene-integration.mjs` | 0 | 通过 | [日志](../../../work/build-cache/run-window/final/final-35-scripts_test-scene-integration_mjs.log) |
| `node scripts/test-scene-jobs.mjs` | 0 | 通过 | [日志](../../../work/build-cache/run-window/final/final-36-scripts_test-scene-jobs_mjs.log) |
| `node scripts/test-scene-json.mjs` | 0 | 通过 | [日志](../../../work/build-cache/run-window/final/final-37-scripts_test-scene-json_mjs.log) |
| `node scripts/test-scene-reconcile.mjs` | 0 | 通过 | [日志](../../../work/build-cache/run-window/final/final-38-scripts_test-scene-reconcile_mjs.log) |
| `node scripts/test-scene-region-edit.mjs` | 0 | 通过 | [日志](../../../work/build-cache/run-window/final/final-39-scripts_test-scene-region-edit_mjs.log) |
| `node scripts/test-scene-render.mjs` | 0 | 通过 | [日志](../../../work/build-cache/run-window/final/final-40-scripts_test-scene-render_mjs.log) |
| `node scripts/test-scene-resources.mjs` | 0 | 通过 | [日志](../../../work/build-cache/run-window/final/final-41-scripts_test-scene-resources_mjs.log) |
| `node scripts/test-scene-state.mjs` | 0 | 通过 | [日志](../../../work/build-cache/run-window/final/final-42-scripts_test-scene-state_mjs.log) |
| `node scripts/test-scene-surfaces.mjs` | 0 | 通过 | [日志](../../../work/build-cache/run-window/final/final-43-scripts_test-scene-surfaces_mjs.log) |
| `node scripts/test-scene-transform.mjs` | 0 | 通过 | [日志](../../../work/build-cache/run-window/final/final-44-scripts_test-scene-transform_mjs.log) |
| `node scripts/test-scene-viewport-input.mjs` | 0 | 通过 | [日志](../../../work/build-cache/run-window/final/final-45-scripts_test-scene-viewport-input_mjs.log) |
| `node scripts/test-scene-viewport.mjs` | 0 | 通过 | [日志](../../../work/build-cache/run-window/final/final-46-scripts_test-scene-viewport_mjs.log) |
| `node scripts/qa/run-window.mjs` | 0 | 通过 | [日志](../../../work/build-cache/run-window/final/final-47-scripts_qa_run-window_mjs.log) |
| `node scripts/qa/run-window-precision.mjs` | 0 | 通过 | [日志](../../../work/build-cache/run-window/final/final-48-scripts_qa_run-window-precision_mjs.log) |
| `node scripts/qa/run-window-visual.mjs` | 0 | 通过 | [日志](../../../work/build-cache/run-window/final/final-49-scripts_qa_run-window-visual_mjs.log) |
| `node scripts/qa/background-run.mjs` | 0 | 通过 | [日志](../../../work/build-cache/run-window/final/final-50-scripts_qa_background-run_mjs.log) |
| `node scripts/qa/canvas-hotkeys.mjs` | 0 | 通过 | [日志](../../../work/build-cache/run-window/final/final-51-scripts_qa_canvas-hotkeys_mjs.log) |
| `node scripts/qa/ux-audit-interactions.mjs` | 0 | 通过 | [日志](../../../work/build-cache/run-window/final/final-52-scripts_qa_ux-audit-interactions_mjs.log) |
| `node scripts/qa/ui-fixes.mjs` | 0 | 通过 | [日志](../../../work/build-cache/run-window/final/final-53-scripts_qa_ui-fixes_mjs.log) |
| `node scripts/qa/structured-adjust.mjs` | 0 | 通过 | [日志](../../../work/build-cache/run-window/final/final-54-scripts_qa_structured-adjust_mjs.log) |
| `node scripts/test-vector-rebuild-ui.mjs` | 0 | 通过 | [日志](../../../work/build-cache/run-window/final/final-55-scripts_test-vector-rebuild-ui_mjs.log) |
| `node scripts/test-vector-rebuild-ui-actions.mjs` | 0 | 通过 | [日志](../../../work/build-cache/run-window/final/final-56-scripts_test-vector-rebuild-ui-actions_mjs.log) |
| `node scripts/qa/structured-device-ui.mjs` | 0 | 通过 | [日志](../../../work/build-cache/run-window/final/final-57-scripts_qa_structured-device-ui_mjs.log) |
| `node scripts/qa/angle-light.mjs` | 0 | 通过 | [日志](../../../work/build-cache/run-window/final/final-58-scripts_qa_angle-light_mjs.log) |
| `node scripts/qa/planar-ui.mjs` | 0 | 通过 | [日志](../../../work/build-cache/run-window/final/final-59-scripts_qa_planar-ui_mjs.log) |
| `node scripts/qa/codex-confirm.mjs` | 0 | 通过 | [日志](../../../work/build-cache/run-window/final/final-60-scripts_qa_codex-confirm_mjs.log) |
| `node scripts/qa/ux-audit.mjs` | 0 | 通过 | [日志](../../../work/build-cache/run-window/final/final-61-scripts_qa_ux-audit_mjs.log) |
| `node scripts/test-agent-comfy-recovery.mjs` | 1 | 原有宿主阻断，未通过 | [日志](../../../work/build-cache/run-window/final/supplemental-test-agent-comfy-recovery.mjs.log) |
| `node scripts/test-agent-creative-scope.mjs` | 1 | 原有宿主阻断，未通过 | [日志](../../../work/build-cache/run-window/final/supplemental-test-agent-creative-scope.mjs.log) |
| `node scripts/test-agent-produced-group-video-frames.mjs` | 1 | 原有宿主阻断，未通过 | [日志](../../../work/build-cache/run-window/final/supplemental-test-agent-produced-group-video-frames.mjs.log) |
| `node scripts/test-agent-review-stability.mjs` | 1 | 原有宿主阻断，未通过 | [日志](../../../work/build-cache/run-window/final/supplemental-test-agent-review-stability.mjs.log) |
| `node scripts/test-agent-text-only-task-scope.mjs` | 1 | 原有宿主阻断，未通过 | [日志](../../../work/build-cache/run-window/final/supplemental-test-agent-text-only-task-scope.mjs.log) |
| `node scripts/test-agent-video-frame-batch-input.mjs` | 1 | 原有宿主阻断，未通过 | [日志](../../../work/build-cache/run-window/final/supplemental-test-agent-video-frame-batch-input.mjs.log) |
| `node scripts/test-director-prompt-review.mjs` | 1 | 原有宿主阻断，未通过 | [日志](../../../work/build-cache/run-window/final/supplemental-test-director-prompt-review.mjs.log) |
| `node scripts/test-local-mcp.mjs` | 0 | 通过 | [日志](../../../work/build-cache/run-window/final/supplemental-test-local-mcp.mjs.log) |

- `test-director-persistence.mjs`：旧断言“原节点停止输出旧成片”失败，未改断言。
- `test-director-prompt-persistence.mjs`：8项通过、1项旧断言失败；断言期待 `/fixture write failure/`，实际为中文检查点保存错误，未放宽断言。
- 其余12条扩展Agent/导演脚本：缺失既有mock导出或Node esbuild不支持`.md?raw`。`test-agent-film-post-audio-confirmation`前12项通过，后续宿主构建阻断；整条仍记录exit=1。修改前源码快照的加载对照同样exit=1，详见[baseline-harness-results.json](baseline-harness-results.json)。不是本轮通过的功能证明。
- `git diff --check` 对本轮触及文件 exit=0；换行警告未修改全局Git配置。新AST检查清单：1817个异步入口、255个执行/任务账本标记、93个模块、32个beginTask、14个RUNNERS和8类重开映射。


## 范围与未验证

- **未验证**：原生 MOMO GUI、真实付费绘画/视频、真实 ComfyUI/GPU 执行、原生 OCR/SAM/蒙版安装/下载、Illustrator/CorelDRAW/Photoshop 等外部程序、真实 FFmpeg 正式交付。没有启动或重启桌面软件，前端修改仅沿用户已有开发实例 HMR。
- **未验证**：导演台所有工位逐一真实后端端到端。本轮对其登记/元数据/会话和有限错误聚合做静态、单元、相关原回归；专项浏览器主要覆盖用户列明的九类任务与批量示例。
- 最近完成为会话内 30 条，不跨应用重启；用户未要求新增持久化历史。源节点/画布删除后仍保留记录，但原目标不存在时原导航守卫会拒绝跳转，不重建节点。
- 原生外部转换器已开始写文件、远程任务已提交的取消能力沿原协议，不能承诺撤销外部写盘或追回计费；本轮未改 Rust 或后端执行协议。
- `App.tsx` 只将原 Toasts 抽到共享通知组件；`SmartCanvas.tsx` 除原导航之外，只给图层组导出补登记/错误收口。这两处超出逐文件白名单的必要最小接线理由是：前者是实际全局 toast 宿主，后者是唯一图层组导出入口；不修改布局、节点拖拽或生成参数。素材/3D/音频工位改动只用于登记与在途界面接回。

测试替身兼容调整见 [test-contracts.md](test-contracts.md)：仅补新增登记 API、通知宿主和“在途/最近完成”选择器，不删除原业务断言。已知导演持久化旧断言单独记录，不以放宽断言换绿灯。
