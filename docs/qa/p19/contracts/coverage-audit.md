# P19 长任务覆盖清单审计

源码基线：948e1d760695afb31e28b8c68d3e4fb28f8af9f1。目标文件：scripts/run-task-coverage.json。只在隔离目录准备候选；没有修改测试、QA登记政策或生产源码。

## 结论素材

原清单主体自2026-11-03起未全面审计；P18只补了视频放大。基线真实测试退出1，原因是AST精确键不匹配。审计保留全部精确清单、显式归属、重开映射和RUNNERS闸门断言。

发现实质缺漏：VectorStructuredText 用户识别文字直接跑本地OCR/字体Worker，只有局部busy。根代理已补父矢量action归属，失败/取消抛回父终态，已在修复后重新采集；候选生成器另有防止仅刷新快照的补漏守卫。其余新增长动作能追到原节点/父批次；环境/存储/可丢弃预览逐项给出排除理由。

下面的源码行提交号是git blame归因；数量变化中会列出该owner全部当前async行，不冒称它们全为新增。删除/迁移单独引用实际修改提交。

## 差异数量

| 分组 | 新键 | 删除/迁移键 | 数量变化键 | 原→现键数 | 原→现AST项数 |
|---|---:|---:|---:|---:|---:|
| calls | 18 | 9 | 0 | 248→257 | 255→264 |
| asyncEntries | 143 | 9 | 12 | 1175→1309 | 1746→1922 |

## 所有调用标记差异

| 键 | 原→现 | 审计理由/归属 | 来源 |
|---|---:|---|---|
| src/core/elementFlat.ts#<模块>#账本:running | 1→0 | 整个旧文件删除；running、beginTask、generateImage及async随入口退役，现役quickElements/planarSheet接替。 | 13ae4fbc |
| src/core/elementFlat.ts#flatElementsToCanvas#beginTask | 1→0 | 整个旧文件删除；running、beginTask、generateImage及async随入口退役，现役quickElements/planarSheet接替。 | 13ae4fbc |
| src/core/elementFlat.ts#flatElementsToCanvas#generateImage | 1→0 | 整个旧文件删除；running、beginTask、generateImage及async随入口退役，现役quickElements/planarSheet接替。 | 13ae4fbc |
| src/core/elementSplit.ts#analyzeElements#chatStream | 1→0 | 旧识别函数/内回调及chatStream/trackRunCommand删除，现役quickElements接替；composeLayerGroup保留。 | 13ae4fbc |
| src/core/elementSplit.ts#analyzeElements#trackRunCommand | 1→0 | 旧识别函数/内回调及chatStream/trackRunCommand删除，现役quickElements接替；composeLayerGroup保留。 | 13ae4fbc |
| src/core/elementSplit.ts#splitElementsToCanvas#beginTask | 1→0 | 旧分层及beginTask/generateImage删除，现役quickElements/partsAssembly接替。 | 13ae4fbc |
| src/core/elementSplit.ts#splitElementsToCanvas#generateImage | 1→0 | 旧分层及beginTask/generateImage删除，现役quickElements/partsAssembly接替。 | 13ae4fbc |
| src/core/enhanceBatchRuntime.ts#runEnhanceBatch#beginTask | 0→1 | 批次登记与调用runFlow的run回调；beginTask(scope:global,boardId)持有整批，onView定位当前真实enhanceLocal节点；取消整批及活动节点。每张runFlow仍由gatedFlight持有nodeId/boardId。 | 49@948e1d76 |
| src/core/enhanceSeedvr.ts#runSeedvrUpscale#runComfyTemplate | 0→1 | 一次模板提交及beforeSubmit回调；执行继承runEnhanceLocal的gatedFlight/signal、promptId取消；configuredHost/probe/check只读设置/object_info并缓存60秒，不启动服务。 | 162@7d4734e1 |
| src/core/enhanceVector.ts#nativePng#原生命令:vector_export | 0→1 | 原生回渲与临时文件promise；原enhanceLocal gatedFlight冻结nodeId/boardId；预检Worker、结构化计算/回渲、vector_export沿signal，backend/decode回调不新增用户任务。 | 158@7d4734e1 |
| src/core/enhanceVector.ts#precheckVectorUpscale#Worker | 0→1 | 可取消主色预检Worker；原enhanceLocal gatedFlight冻结nodeId/boardId；预检Worker、结构化计算/回渲、vector_export沿signal，backend/decode回调不新增用户任务。 | 86@7d4734e1 |
| src/core/nodeEdit.ts#applyEnhanceInner#generateImage | 1→0 | 删除applyEnhance及Inner；唯一菜单调用改建enhanceLocal(model)，generateImage迁runner原gatedFlight。 | df665859 |
| src/core/partsAssembly.ts#exportParts#productionRun | 0→1 | 全部格式导出及字体复制回调；组装/所有格式导出经QuickElementsPanel.action→beginTask(nodeId,boardId,quick)，ExportStep经onAction；partsAssemblyPreview为按指纹缓存的可丢弃显示预览。原source/board/稿件/矢量快照仍守卫。 | 634@13ae4fbc |
| src/core/partsComfyEngine.ts#runPartsComfy#runComfyTemplate | 0→1 | 一次现有模板提交；runQuickElements或partsTextRepair在原quick任务内调用，冻结用户所选独立模板；原signal/cancelOnAbort、参考顺序和strictImageDownload，不换模板或服务。 | 81@0e45d1dd |
| src/core/partsFontMatch.ts#scanGlyphsInWorker#Worker | 0→1 | 字形覆盖Worker扫描；拆件由partsText.task/QuickElementsPanel.action持有；结构化文字由父矢量action（P19补漏）持有nodeId/boardId。字形Worker按signal移除取消请求，缓存Worker不是独立任务。 | 106@2f6083eb |
| src/core/partsPixelClient.ts#pump#Worker | 0→1 | 向有界Worker池加载/分发的IIFE；父runQuickElements/partsText.task或组装/显示预览持有job归属；runPartsPixelTask沿调用signal，pump不提交模型，取消/迟到保护，fallback同算法。 | 29@780fb665 |
| src/core/partsText.ts#task#beginTask | 0→1 | 显式归属/失效取消/终态；task显式beginTask(quick-elements:jobId,sourceNodeId,boardId,quick)，冻结job/revision/source，换源取消并endTask；手动OCR/字体/LaMa经task，自动去字与结果OCR沿runQuickElements signal/guard。环境查询/编码不另登记。 | 59@13ae4fbc |
| src/core/partsTextRepair.ts#modelPartTextRepair#acquireSlot | 0→1 | 一次同模型局部去字/预算/计费/局部合成；手动经partsText.task、自动经runQuickElements，均持有sourceNodeId/boardId/quick；接收冻结card/signal/onAttempt。acquireSlot只限流，保留预算、成功/失败记账和同模型一次提交。 | 58@fa3a6e85 |
| src/core/partsTextRepair.ts#modelPartTextRepair#generateImage | 0→1 | 一次同模型局部去字/预算/计费/局部合成；手动经partsText.task、自动经runQuickElements，均持有sourceNodeId/boardId/quick；接收冻结card/signal/onAttempt。acquireSlot只限流，保留预算、成功/失败记账和同模型一次提交。 | 68@fa3a6e85 |
| src/core/runner.ts#createPixelWorker#Worker | 0→1 | 原放大任务的分区Worker工厂；RUNNERS全表/Agent严格派生均经gatedFlight；新增付费generateImage和hybrid Worker沿taskSignal(id)/原boardId。分阶段/批次仍由registeredNodeCommand/runNodeBatch汇总。 | 1472@948e1d76 |
| src/core/runner.ts#runEnhanceLocal#generateImage | 0→1 | 从nodeEdit迁入模型重绘，沿统一预算/信号/计费；RUNNERS全表/Agent严格派生均经gatedFlight；新增付费generateImage和hybrid Worker沿taskSignal(id)/原boardId。分阶段/批次仍由registeredNodeCommand/runNodeBatch汇总。 | 1176@df665859 |
| src/core/vectorRebuild/structured/client.ts#prepareStructuredOutput#Worker | 0→1 | 输出整理Worker或同算法回退；生成/调节继承vectorRebuild.runner或VectorStructuredAdjustment已登记任务；输出整理由父保存动作传signal，完成/取消terminate，不重复通知。 | 93@ebc74ea5 |
| src/core/vectorRebuild/structured/paletteClient.ts#request#Worker | 0→1 | 有限Worker预览请求；VectorStructuredControls effect启动色板/框选预览，换配置/卸载signal abort并terminate；不发布候选、落盘、调用模型。完整生成仍经矢量任务，不对每次预览发完成通知。 | 36@ebc74ea5 |
| src/core/vectorRebuild/structured/parallelFit.ts#fitSources#Worker | 0→1 | 跨部件并行调度，接替旧fitter Worker；ebc74ea5把单件fitter Worker调度移至fitSources，实际工作未删除；生命周期属结构化父会话，dispose终止在途，保持结果顺序，不新增模型任务。 | 48@ebc74ea5 |
| src/core/vectorRebuild/structured/parallelFit.ts#fitter#Worker | 1→0 | Worker创建迁到fitSources，实际拟合未删；同时加入新Worker项，兼容fitter仍在且工厂async1→2。 | ebc74ea5 |
| src/core/vectorRebuild/structured/parallelOptimize.ts#fit#Worker | 0→1 | 有界/超时的优化Worker调度；optimizeStructure的optimizerFactory使用；只生成路径候选，质量守门仍在父线程，生命周期随结构化会话，dispose终止在途。 | 43@948e1d76 |
| src/core/vectorRebuild/structured/partVision.ts#detectPartsByVision#chatStream | 0→1 | 一次识图请求并解析部件框/蒙版；仅用户显式partEngine=vision时，由vectorRebuild.runner原beginTask调用；冻结card、预算与signal，缓存含模型，不单独登记重复任务或换服务。 | 64@2f6083eb |

## 所有异步入口差异

### src/core/agentRuntime/canvasAssetRegistration.ts

静态保存：从 canvasBridge 拆出的现有图片登记；不生成。requestId 去重且冻结 boardId/nodeId/inputRevision/sourceSignature，复用 collect/confirmPersisted。

| AST owner | 原→现 | 逐项目的/删除依据 | 来源行/提交 |
|---|---:|---|---|
| apply | 0→2 | 登记及重复请求落盘确认 | 26@948e1d76, 28@948e1d76 |
| createAgentCanvasAssetCommands | 0→1 | 异步请求键摘要 | 23@948e1d76 |

### src/core/agentRuntime/canvasBridge.ts

| AST owner | 原→现 | 逐项目的/删除依据 | 来源行/提交 |
|---|---:|---|---|
| apply | 2→0 | 原静态资产登记3个async移至canvasAssetRegistration.ts，canvasBridge重导出，能力未删。 | 948e1d76 |
| createAgentCanvasAssetCommands | 1→0 | 原静态资产登记3个async移至canvasAssetRegistration.ts，canvasBridge重导出，能力未删。 | 948e1d76 |

### src/core/agentRuntime/derivedAvailability.ts

只读预检：目标规划的本机5秒 system_stats/queue 查询；沿原 signal，不启动服务或提交模型。

| AST owner | 原→现 | 逐项目的/删除依据 | 来源行/提交 |
|---|---:|---|---|
| readAgentSeedvrAvailability | 0→1 | 核对本机GPU和空闲队列 | 5@948e1d76 |

### src/core/agentRuntime/derivedLifecycle.ts

父目标审核：goalLifecycleHost.prepare 的派生分支；绑定原 run/task/attempt/board，只读实际文件尺寸，不新开模型审核。

| AST owner | 原→现 | 逐项目的/删除依据 | 来源行/提交 |
|---|---:|---|---|
| reviewAgentDerivedArtifacts | 0→1 | 核对派生回执和真实文件 | 6@948e1d76 |

### src/core/agentRuntime/derivedOutputHost.ts

父节点核验：canvasTaskHostAdapter 在原结果补回执；继承 verify/signal 和 run.boardId/task.nodeId/attemptId。

| AST owner | 原→现 | 逐项目的/删除依据 | 来源行/提交 |
|---|---:|---|---|
| reviewAgentDerivedOutput | 0→1 | 读实际字节SHA、尺寸和生产门禁 | 7@948e1d76 |

### src/core/agentRuntime/derivedPlanContext.ts

父规划读取：只读本次派生步骤引用图片，沿规划 signal，不扫描或生成其他产物。

| AST owner | 原→现 | 逐项目的/删除依据 | 来源行/提交 |
|---|---:|---|---|
| agentDerivedPlanImageSizes | 0→2 | 尺寸读取函数及其并行map | 5@948e1d76, 7@948e1d76 |

### src/core/agentRuntime/goalLifecycleHost.ts

父目标审核：prepare 的新增 readCurrentSource/inspectCriteria 回调使用原 run/task/attempt/signal；beforeRequest 来源、预算和意图持久化仍在原审核链内。

| AST owner | 原→现 | 逐项目的/删除依据 | 来源行/提交 |
|---|---:|---|---|
| prepare | 5→7 | 质量审核中的本地来源/技术回调，5→7 | 240@3292f9e8, 266@13ae4fbc, 267@13ae4fbc, 268@3292f9e8, 276@3292f9e8, 282@3292f9e8, 283@13ae4fbc |

### src/core/agentRuntime/goalSupervisorHost.ts

原回执复验：真人显式复验旧工具校验拒绝；withAgentGoalRunOwnership 持有原 run，核 board/对话/模型签名，只保存未派发证明，不重放或自动继续。

| AST owner | 原→现 | 逐项目的/删除依据 | 来源行/提交 |
|---|---:|---|---|
| reconcileAgentGoalToolValidationPreflight | 0→2 | 复验函数和原run所有权回调 | 384@13ae4fbc, 402@13ae4fbc |

### src/core/agentRuntime/workbenchTools.ts

能力内部预览：canvas.arrange 的 preview/apply 共用 capability ctx.signal/boardId/对话/fingerprint，先核对来源再原子提交，不调用模型。

| AST owner | 原→现 | 逐项目的/删除依据 | 来源行/提交 |
|---|---:|---|---|
| run | 0→1 | 一次apply内共享preview的回调 | 44@948e1d76 |

### src/core/blobStore.ts

存储设施：原画布保存/加载的blob去重队列；无生成提交、独立媒体任务或可跳转产物。变化来自同步capture/异步finish拆分。

| AST owner | 原→现 | 逐项目的/删除依据 | 来源行/提交 |
|---|---:|---|---|
| ensureWritten | 1→2 | 写盘去重promise新增1项 | 59@a1415ac7, 63@780fb665 |
| externalizeBoards | 2→1 | 内部回调移到finish，2→1 | 167@780fb665 |
| finish | 0→1 | 快照hash与写盘收尾 | 149@780fb665 |
| hydrateBoards | 2→3 | 浏览器walk回调新增，2→3 | 174@a1415ac7, 175@ebc74ea5, 176@a1415ac7 |

### src/core/browserStorage.ts

存储设施：persist.ts 的IndexedDB/localStorage后端；读写JSON、迁移与usage估算，无模型提交或独立媒体任务。错误交原持久化层。

| AST owner | 原→现 | 逐项目的/删除依据 | 来源行/提交 |
|---|---:|---|---|
| getBrowserStorageStatus | 0→1 | 读取后端与站点用量估算 | 115@948e1d76 |
| loadBrowserJSON | 0→1 | 读取和迁移JSON | 60@948e1d76 |
| saveBrowserJSON | 0→1 | 事务写入和配额反馈 | 86@948e1d76 |

### src/core/canvasTask/derivedRunner.ts

统一节点子步骤：仅 strict runCanvasTaskNode→gatedFlight 调用；父持有beginTask(nodeId,boardId)/signal。policy.submit后调用原放大或矢量，沿assertCurrent绑定原attempt。

| AST owner | 原→现 | 逐项目的/删除依据 | 来源行/提交 |
|---|---:|---|---|
| runCanvasDerivedTask | 0→2 | 派生适配和默认settleAssets空回调 | 11@948e1d76, 11@948e1d76 |

### src/core/elementFlat.ts

| AST owner | 原→现 | 逐项目的/删除依据 | 来源行/提交 |
|---|---:|---|---|
| flatElementsToCanvas | 1→0 | 整个旧文件删除；running、beginTask、generateImage及async随入口退役，现役quickElements/planarSheet接替。 | 13ae4fbc |

### src/core/elementSplit.ts

现役合成：仅保留 composeLayerGroup→trackRunCommand(groupId,boardId)，layerGroupForExport为子步骤；旧识别/分层由13ae4fbc退役并由quickElements承接。

| AST owner | 原→现 | 逐项目的/删除依据 | 来源行/提交 |
|---|---:|---|---|
| analyzeElements | 2→0 | 旧识别函数/内回调及chatStream/trackRunCommand删除，现役quickElements接替；composeLayerGroup保留。 | 13ae4fbc |
| splitElementsToCanvas | 1→0 | 旧分层及beginTask/generateImage删除，现役quickElements/partsAssembly接替。 | 13ae4fbc |

### src/core/enhanceBatch.ts

父批次调度：纯调度不访问store/生成API，接收runEnhanceBatch传入的signal/run；每张只调一次runFlow并进入节点gatedFlight。

| AST owner | 原→现 | 逐项目的/删除依据 | 来源行/提交 |
|---|---:|---|---|
| scheduleEnhanceBatch | 0→1 | 固定批次汇总调度 | 145@948e1d76 |
| worker | 0→1 | 同signal/资源池的逐项队列 | 154@948e1d76 |

### src/core/enhanceBatchRuntime.ts

独立批次长命令：beginTask(scope:global,boardId)持有整批，onView定位当前真实enhanceLocal节点；取消整批及活动节点。每张runFlow仍由gatedFlight持有nodeId/boardId。

| AST owner | 原→现 | 逐项目的/删除依据 | 来源行/提交 |
|---|---:|---|---|
| runEnhanceBatch | 0→2 | 批次登记与调用runFlow的run回调 | 42@948e1d76, 66@948e1d76 |

### src/core/enhanceEstimate.ts

放大预检子步骤：生产由enhanceVector.precheckVectorUpscale从原enhanceLocal signal调用；Worker只做固定小图主色估计，随请求结束/取消，不提交生成。

| AST owner | 原→现 | 逐项目的/删除依据 | 来源行/提交 |
|---|---:|---|---|
| <模块> | 0→1 | momo-vector-precheck消息处理 | 158@7d4734e1 |
| measureVectorPrecheck | 0→1 | 面积平均和主色误差筛查 | 110@7d4734e1 |

### src/core/enhanceHybrid.ts

放大子步骤：runner.runEnhanceLocal原gatedFlight内调用，只接收已完成本地结果；pixelTask沿signal且取消terminate，失败复用同一本地结果，不另开生成。

| AST owner | 原→现 | 逐项目的/删除依据 | 来源行/提交 |
|---|---:|---|---|
| <模块> | 0→1 | momo-enhance-hybrid消息处理 | 431@948e1d76 |
| computeTask | 0→1 | 像素确定性计算 | 406@948e1d76 |
| hybridUpscale | 0→1 | 分区/矢量/合成/回评 | 329@948e1d76 |
| pixelTask | 0→1 | 可取消像素Worker请求 | 416@948e1d76 |

### src/core/enhanceSeedvr.ts

放大子步骤/只读检查：执行继承runEnhanceLocal的gatedFlight/signal、promptId取消；configuredHost/probe/check只读设置/object_info并缓存60秒，不启动服务。

| AST owner | 原→现 | 逐项目的/删除依据 | 来源行/提交 |
|---|---:|---|---|
| checkSeedvrAvailability | 0→1 | 复用可用性预检 | 76@948e1d76 |
| configuredHost | 0→1 | 读取已配置host | 45@7d4734e1 |
| probeSeedvrAvailability | 0→1 | 探活和读取节点模型 | 49@948e1d76 |
| runSeedvrUpscale | 0→2 | 一次模板提交及beforeSubmit回调 | 88@7d4734e1, 166@7d4734e1 |

### src/core/enhanceSeedvrPixels.ts

放大像素子步骤：SeedVR2/分区方式的确定性缩放和Alpha合回，继承当前signal，不请求模型或独立通知。

| AST owner | 原→现 | 逐项目的/删除依据 | 来源行/提交 |
|---|---:|---|---|
| resample | 0→1 | 分行缩放 | 76@7d4734e1 |
| resizeSeedvrPixels | 0→1 | 对齐目标尺寸 | 101@7d4734e1 |
| restoreSeedvrAlpha | 0→1 | 原图Alpha合回 | 106@7d4734e1 |

### src/core/enhanceVector.ts

放大子步骤：原enhanceLocal gatedFlight冻结nodeId/boardId；预检Worker、结构化计算/回渲、vector_export沿signal，backend/decode回调不新增用户任务。

| AST owner | 原→现 | 逐项目的/删除依据 | 来源行/提交 |
|---|---:|---|---|
| browserPng | 0→1 | 浏览器SVG回渲 | 166@7d4734e1 |
| nativePng | 0→2 | 原生回渲与临时文件promise | 147@7d4734e1, 155@7d4734e1 |
| precheckVectorUpscale | 0→1 | 可取消主色预检Worker | 83@7d4734e1 |
| renderVectorUpscalePng | 0→1 | 为分区方式回渲既定结果 | 297@948e1d76 |
| vectorUpscale | 0→3 | 矢量化/回渲/decode质量回评 | 199@7d4734e1, 211@7d4734e1, 212@7d4734e1 |

### src/core/imagePixels.ts

共享I/O适配：调用它的拆件/编辑/矢量任务或只读预览拥有归属；asset/远程先fetchBytes再安全解码，没有模型提交或独立写入。可传signal路径前后检查取消。

| AST owner | 原→现 | 逐项目的/删除依据 | 来源行/提交 |
|---|---:|---|---|
| canvasPng | 0→1 | 画布PNG编码 | 49@780fb665 |
| decodeImagePixels | 0→1 | Worker内解码并释放bitmap | 39@780fb665 |
| imageCanvas | 0→1 | 创建像素安全画布 | 28@780fb665 |
| imagePixelBytes | 0→2 | 加载字节及data/blob fetch分支 | 14@780fb665, 17@780fb665 |
| imagePng | 0→1 | 已有图片PNG转换 | 58@780fb665 |
| loadImage | 0→1 | 图片解码 | 20@780fb665 |
| pixelsPng | 0→1 | RGBA编码 | 53@780fb665 |
| readImagePixels | 0→1 | 读回RGBA | 35@780fb665 |

### src/core/layering.ts

原导出子步骤：Photoshop真图层TIFF替换已删除多页TIFF；QuickElementsPanel.action或EditPanels原导出任务持有nodeId/boardId，只编码保存已有图层。

| AST owner | 原→现 | 逐项目的/删除依据 | 来源行/提交 |
|---|---:|---|---|
| exportLayeredTiff | 1→0 | 多页TIFF删除，替换exportPhotoshopTiff真图层；新async项同步登记。 | 13ae4fbc |
| exportPhotoshopTiff | 0→1 | 复用PSD图层段写TIFF | 191@13ae4fbc |

### src/core/nodeEdit.ts

现役编辑命令：mediaCommand持有原nodeId/boardId/editor；applyEnhance/Inner于df665859删除，高清入口只创建enhanceLocal(model)节点，实际执行迁到runner.gatedFlight。

| AST owner | 原→现 | 逐项目的/删除依据 | 来源行/提交 |
|---|---:|---|---|
| applyEnhance | 1→0 | 删除applyEnhance及Inner；唯一菜单调用改建enhanceLocal(model)，generateImage迁runner原gatedFlight。 | df665859 |
| applyEnhanceInner | 1→0 | 删除applyEnhance及Inner；唯一菜单调用改建enhanceLocal(model)，generateImage迁runner原gatedFlight。 | df665859 |

### src/core/onboarding.ts

只读环境查询：并行读取本机Codex登录状态/Comfy探活，不登录、启动服务或生成，没有独立媒体结果。

| AST owner | 原→现 | 逐项目的/删除依据 | 来源行/提交 |
|---|---:|---|---|
| detectOnboardingServices | 0→1 | 汇总两项只读连接状态 | 68@948e1d76 |

### src/core/partsAssembly.ts

面板子步骤/预览：组装/所有格式导出经QuickElementsPanel.action→beginTask(nodeId,boardId,quick)，ExportStep经onAction；partsAssemblyPreview为按指纹缓存的可丢弃显示预览。原source/board/稿件/矢量快照仍守卫。

| AST owner | 原→现 | 逐项目的/删除依据 | 来源行/提交 |
|---|---:|---|---|
| assembleParts | 0→1 | 发布原位图层组 | 392@0e45d1dd |
| exportParts | 0→2 | 全部格式导出及字体复制回调 | 536@ebc74ea5, 622@ebc74ea5 |
| partsAssemblyPreview | 0→1 | 有界显示预览和原稿参考 | 356@0e45d1dd |
| partsExportData | 0→1 | 导出层/合成准备 | 438@13ae4fbc |
| partsFontFiles | 0→1 | 筛选允许复制的本机字体 | 519@ebc74ea5 |
| partsVectorSvg | 0→1 | 现有部件/文字组成SVG | 482@ebc74ea5 |
| preparePartsAssembly | 0→2 | 变化件准备和pending work | 255@0e45d1dd, 270@0e45d1dd |
| saveBytes | 0→1 | 保存或下载已有文件 | 472@13ae4fbc |
| writePartsFontManifest | 0→2 | 字体清单及受限复制回调 | 528@ebc74ea5, 531@ebc74ea5 |

### src/core/partsComfyEngine.ts

拆件协议子步骤：runQuickElements或partsTextRepair在原quick任务内调用，冻结用户所选独立模板；原signal/cancelOnAbort、参考顺序和strictImageDownload，不换模板或服务。

| AST owner | 原→现 | 逐项目的/删除依据 | 来源行/提交 |
|---|---:|---|---|
| runPartsComfy | 0→1 | 一次现有模板提交 | 56@0e45d1dd |

### src/core/partsFontMatch.ts

文字计算子步骤：拆件由partsText.task/QuickElementsPanel.action持有；结构化文字由父矢量action（P19补漏）持有nodeId/boardId。字形Worker按signal移除取消请求，缓存Worker不是独立任务。

| AST owner | 原→现 | 逐项目的/删除依据 | 来源行/提交 |
|---|---:|---|---|
| autoMatchPartFonts | 0→1 | 同字号簇自动匹配 | 370@2f6083eb |
| fitPartText | 0→1 | 字号墨迹贴框 | 338@2f6083eb |
| matchPartFonts | 0→1 | 返回候选字体 | 334@2f6083eb |
| partFontInkSource | 0→1 | 真实文字墨迹图 | 220@948e1d76 |
| rankPartFonts | 0→1 | 本机字体评分 | 276@2f6083eb |
| scan | 0→1 | 字体池分片扫描 | 278@2f6083eb |
| scanGlyphsInWorker | 0→1 | 字形覆盖Worker扫描 | 97@2f6083eb |

### src/core/partsPixelClient.ts

像素请求适配：父runQuickElements/partsText.task或组装/显示预览持有job归属；runPartsPixelTask沿调用signal，pump不提交模型，取消/迟到保护，fallback同算法。

| AST owner | 原→现 | 逐项目的/删除依据 | 来源行/提交 |
|---|---:|---|---|
| fallback | 0→1 | 按原signal主线程回退 | 20@780fb665 |
| pump | 0→1 | 向有界Worker池加载/分发的IIFE | 42@780fb665 |
| runPartsPixelTask | 0→1 | 像素请求和取消等待 | 56@780fb665 |

### src/core/partsPixelWorker.ts

父像素请求执行器：只由partsPixelClient消息驱动，read/run/onmessage仅解码处理像素，不调用模型或更新store；请求方持有任务与终态。

| AST owner | 原→现 | 逐项目的/删除依据 | 来源行/提交 |
|---|---:|---|---|
| <模块> | 0→1 | 像素Worker消息处理 | 121@780fb665 |
| createPartsPixelExecutor | 0→2 | read/run两个async成员 | 55@780fb665, 65@780fb665 |

### src/core/partsText.ts

独立文字命令/生成子步骤：task显式beginTask(quick-elements:jobId,sourceNodeId,boardId,quick)，冻结job/revision/source，换源取消并endTask；手动OCR/字体/LaMa经task，自动去字与结果OCR沿runQuickElements signal/guard。环境查询/编码不另登记。

| AST owner | 原→现 | 逐项目的/删除依据 | 来源行/提交 |
|---|---:|---|---|
| autoCleanPartText | 0→1 | 原重绘或OCR的同源自动补救 | 308@fa3a6e85 |
| canvasFrom | 0→1 | 文字图片解码 | 38@13ae4fbc |
| checkPartResultText | 0→1 | 本轮结果的残字OCR | 383@ebc74ea5 |
| classifyPartText | 0→1 | 纯文字像素判定 | 197@ebc74ea5 |
| completePartOcr | 0→1 | OCR后字体/纯文字/去字收尾 | 186@2f6083eb |
| partFontMatches | 0→1 | 父onAction内字体候选 | 183@13ae4fbc |
| partTextReference | 0→1 | 原裁片和文字标注参考 | 396@fa3a6e85 |
| partsTextAvailability | 0→1 | 只读OCR/LaMa/字体环境 | 31@13ae4fbc |
| recognize | 0→1 | 扫描像素和OCR归一化 | 43@ebc74ea5 |
| recognizePartText | 0→1 | 旧结果OCR的task回调 | 151@13ae4fbc |
| recognizeSheetPartText | 0→1 | 总稿裁片OCR的task回调 | 70@13ae4fbc |
| refreshPartText | 0→2 | 逐件task匹配字体/颜色及其回调 | 204@ebc74ea5, 207@ebc74ea5 |
| repairPartMask | 0→1 | LaMa补底/像素合回 | 357@ebc74ea5 |
| repairPartTextItem | 0→3 | 去字/残字/模糊复检的3个内部async | 250@fa3a6e85, 273@fa3a6e85, 276@fa3a6e85 |
| restoreIgnoredPartText | 0→1 | 恢复文字/匹配/清底task回调 | 165@2f6083eb |
| setPartTextMode | 0→1 | 文字模式后逐件task | 112@13ae4fbc |
| supplementMergedPartText | 0→1 | 合并后补行，仍进task | 103@2f6083eb |
| task | 0→1 | 显式归属/失效取消/终态 | 54@13ae4fbc |

### src/core/partsTextLayout.ts

文字渲染子步骤：仅渲染已确认文字，由partsAssembly/quickElements持有原quick归属；纯模块无store反向依赖或生成API。

| AST owner | 原→现 | 逐项目的/删除依据 | 来源行/提交 |
|---|---:|---|---|
| preparePartText | 0→1 | 已有文字布局/渲染 | 45@fa3a6e85 |

### src/core/partsTextRepair.ts

原quick的额外模型子步骤：手动经partsText.task、自动经runQuickElements，均持有sourceNodeId/boardId/quick；接收冻结card/signal/onAttempt。acquireSlot只限流，保留预算、成功/失败记账和同模型一次提交。

| AST owner | 原→现 | 逐项目的/删除依据 | 来源行/提交 |
|---|---:|---|---|
| inspectPartTextRepair | 0→1 | 已有修补图的模糊检查 | 26@fa3a6e85 |
| modelPartTextRepair | 0→1 | 一次同模型局部去字/预算/计费/局部合成 | 54@fa3a6e85 |
| partTextAlphaMask | 0→1 | 蒙版Alpha转换 | 18@fa3a6e85 |

### src/core/posterEnv.ts

只读环境查询：只读OCR/LaMa模型路径和字体清单，不安装/下载/调用OCR或修补；用于提示和既有文字任务预检。

| AST owner | 原→现 | 逐项目的/删除依据 | 来源行/提交 |
|---|---:|---|---|
| checkPosterEnvironment | 0→2 | 环境汇总和GPU路径exists回调 | 22@13ae4fbc, 25@ebc74ea5 |
| posterModelFiles | 0→2 | 并行exists检查 | 13@13ae4fbc, 16@13ae4fbc |

### src/core/quickElementRules.ts

原quick队列子步骤：接收原signal，本地像素与模型分开限流，不访问store或新建生成，真正命令仍由runQuickElements beginTask持有。

| AST owner | 原→现 | 逐项目的/删除依据 | 来源行/提交 |
|---|---:|---|---|
| runQuickQueue | 1→2 | 队列回调从1→2，本地/模型分流 | 194@ebc74ea5, 202@ebc74ea5 |
| withQuickLocalTask | 0→1 | 受限本地槽位 | 184@ebc74ea5 |

### src/core/quickElements.ts

现役拆件命令：原beginTask绑定sourceNodeId/boardId/quick；合并提交后补OCR走partsText.task，新增本地工作沿原signal/guard，不另建生成或通知。

| AST owner | 原→现 | 逐项目的/删除依据 | 来源行/提交 |
|---|---:|---|---|
| editQuickElements | 0→1 | 合并后补OCR的then回调 | 99@2f6083eb |
| local | 0→1 | 受本地限流的像素子步骤 | 417@ebc74ea5 |
| runQuickElements | 2→4 | 本地前后处理/记录回调2→4 | 353@3292f9e8, 412@3292f9e8, 416@ebc74ea5, 481@ebc74ea5 |
| sheetCanvas | 0→1 | 总稿图片解码 | 134@13ae4fbc |

### src/core/runner.ts

主节点长命令：RUNNERS全表/Agent严格派生均经gatedFlight；新增付费generateImage和hybrid Worker沿taskSignal(id)/原boardId。分阶段/批次仍由registeredNodeCommand/runNodeBatch汇总。

| AST owner | 原→现 | 逐项目的/删除依据 | 来源行/提交 |
|---|---:|---|---|
| storeEnhanceOutput | 0→1 | 已有放大结果转换容器/存资产 | 1035@7d4734e1 |

### src/core/semanticMask.ts

抠图父命令子步骤：父SemanticCutoutCard/场景任务传signal；readMask只解码已有及一次本地补点蒙版，不请求视觉模型。

| AST owner | 原→现 | 逐项目的/删除依据 | 来源行/提交 |
|---|---:|---|---|
| composeSemanticMask | 1→2 | 蒙版合成/本地补点decode回调，1→2 | 9@948e1d76, 23@948e1d76 |

### src/core/stores/boardStore.ts

存储设施：原saveBoardSnapshot保存链的ready回调等待前驱/检查序号和保护模式；无模型/独立产物任务，保留严格flush语义。

| AST owner | 原→现 | 逐项目的/删除依据 | 来源行/提交 |
|---|---:|---|---|
| saveBoardSnapshot | 2→3 | 外置前ready回调新增，2→3 | 656@3292f9e8, 667@780fb665, 679@780fb665 |

### src/core/vectorRebuild/runner.ts

原矢量命令子步骤：run显式beginTask(draft.nodeId,draft.boardId,vector)，新增缓存loader沿taskSignal/ctrl.signal加载识别或去字，不扩执行权限。

| AST owner | 原→现 | 逐项目的/删除依据 | 来源行/提交 |
|---|---:|---|---|
| run | 3→4 | 分阶段输入缓存loader新增，3→4 | 94@51a77c74, 186@51a77c74, 196@ebc74ea5, 223@3292f9e8 |

### src/core/vectorRebuild/structured/client.ts

原矢量Worker适配：生成/调节继承vectorRebuild.runner或VectorStructuredAdjustment已登记任务；输出整理由父保存动作传signal，完成/取消terminate，不重复通知。

| AST owner | 原→现 | 逐项目的/删除依据 | 来源行/提交 |
|---|---:|---|---|
| prepareStructuredOutput | 0→1 | 输出整理Worker或同算法回退 | 86@ebc74ea5 |

### src/core/vectorRebuild/structured/optimize.ts

原矢量计算子步骤：结构化Worker/原矢量任务内合并候选和像素守门；异常退未优化，取消上抛，finally dispose并行优化器，不另建生成。

| AST owner | 原→现 | 逐项目的/删除依据 | 来源行/提交 |
|---|---:|---|---|
| buildOptimizationSnapshot | 0→2 | 优化前快照和栅格回评回调 | 386@ebc74ea5, 392@ebc74ea5 |
| mergeAdjacentObjects | 0→1 | 相邻对象合并守门 | 133@ebc74ea5 |
| mergeNearbyObjects | 0→1 | 附近对象合并守门 | 169@ebc74ea5 |
| optimizeStructure | 0→3 | 主优化/串行适配/分片回调，共3个async | 406@948e1d76, 409@948e1d76, 412@948e1d76 |

### src/core/vectorRebuild/structured/paletteClient.ts

可丢弃显示预览：VectorStructuredControls effect启动色板/框选预览，换配置/卸载signal abort并terminate；不发布候选、落盘、调用模型。完整生成仍经矢量任务，不对每次预览发完成通知。

| AST owner | 原→现 | 逐项目的/删除依据 | 来源行/提交 |
|---|---:|---|---|
| analyzeMergePalette | 0→1 | 当前图/校对的色板显示缓存 | 58@ebc74ea5 |
| mergePaletteRegions | 0→1 | 已有颜色区域的框选统计 | 69@ebc74ea5 |
| probeImageTransparency | 0→1 | 只读透明度预览 | 52@ebc74ea5 |

### src/core/vectorRebuild/structured/paletteWorker.ts

父预览执行器：只响应paletteClient透明度/主色/区域查询，由请求方失效终止；不改画布或保存/生成产物。

| AST owner | 原→现 | 逐项目的/删除依据 | 来源行/提交 |
|---|---:|---|---|
| <模块> | 0→1 | 色板Worker消息处理 | 33@ebc74ea5 |
| imageTransparency | 0→1 | 透明度解码 | 15@ebc74ea5 |

### src/core/vectorRebuild/structured/parallelFit.ts

矢量并行拟合子步骤：ebc74ea5把单件fitter Worker调度移至fitSources，实际工作未删除；生命周期属结构化父会话，dispose终止在途，保持结果顺序，不新增模型任务。

| AST owner | 原→现 | 逐项目的/删除依据 | 来源行/提交 |
|---|---:|---|---|
| createParallelPartFitter | 1→2 | fitSources和兼容fitter两个async，1→2 | 26@ebc74ea5, 89@ebc74ea5 |
| fitSources | 0→1 | 跨部件并行调度，接替旧fitter Worker | 56@ebc74ea5 |

### src/core/vectorRebuild/structured/parallelOptimize.ts

结构优化并行子步骤：optimizeStructure的optimizerFactory使用；只生成路径候选，质量守门仍在父线程，生命周期随结构化会话，dispose终止在途。

| AST owner | 原→现 | 逐项目的/删除依据 | 来源行/提交 |
|---|---:|---|---|
| createParallelPathOptimizer | 0→1 | Worker分片async map | 25@948e1d76 |
| fit | 0→1 | 有界/超时的优化Worker调度 | 50@948e1d76 |

### src/core/vectorRebuild/structured/partVision.ts

原矢量的视觉模型子步骤：仅用户显式partEngine=vision时，由vectorRebuild.runner原beginTask调用；冻结card、预算与signal，缓存含模型，不单独登记重复任务或换服务。

| AST owner | 原→现 | 逐项目的/删除依据 | 来源行/提交 |
|---|---:|---|---|
| detectPartsByVision | 0→1 | 一次识图请求并解析部件框/蒙版 | 49@2f6083eb |

### src/core/vectorRebuild/structured/stageCache.ts

父任务缓存/摘要：阶段键/输入缓存由原vector Worker/runner读取；source SHA、配置键和structuredClone防污染，失败/取消不缓存。fingerprints仅验收使用，不是产品生成命令。

| AST owner | 原→现 | 逐项目的/删除依据 | 来源行/提交 |
|---|---:|---|---|
| <模块> | 0→1 | fingerprints异步方法本体，AST owner归为模块 | 79@51a77c74 |
| cacheHash | 0→1 | 缓存键SHA摘要 | 11@51a77c74 |
| cachedStructuredInput | 0→2 | 同源load去重/取消与内部IIFE | 97@51a77c74, 103@51a77c74 |
| fingerprints | 0→1 | fingerprints内验收用递归encode回调 | 80@51a77c74 |
| structuredStageKeys | 0→2 | 按阶段依赖生成摘要及key回调 | 119@948e1d76, 124@51a77c74 |

### src/core/vectorRebuild/structuredCandidate.ts

有限候选编码/切换：只gzip或回放已验收路径，不重跑几何/模型；解压硬上限5MB。生成时属原矢量任务，用户切换后persistStructured的vector-save保存原节点。

| AST owner | 原→现 | 逐项目的/删除依据 | 来源行/提交 |
|---|---:|---|---|
| packStructureSnapshot | 0→1 | gzip另一个路径版本 | 201@ebc74ea5 |
| switchStructureOptimization | 0→1 | 有界解压/切换已验收快照 | 209@ebc74ea5 |

### src/core/vectorRebuild/structuredRender.ts

父任务输出子步骤：structured/client.prepareStructuredOutput短期Worker驱动，继承生成/保存signal；候选压缩/SVG报告不新建生成任务。

| AST owner | 原→现 | 逐项目的/删除依据 | 来源行/提交 |
|---|---:|---|---|
| <模块> | 0→1 | 输出Worker消息处理 | 45@ebc74ea5 |
| prepareStructuredOutputLocal | 0→1 | 候选/SVG整理 | 8@ebc74ea5 |

### src/core/vectorRebuild/structuredText.ts

原矢量本地OCR/去字：环境查询只读。用户识别由VectorStructuredText经父action（P19补漏）持有nodeId/boardId/vector；prepareStructuredTextForRun在原runner任务内，OCR/LaMa/字体沿signal，无绘画/对话模型。

| AST owner | 原→现 | 逐项目的/删除依据 | 来源行/提交 |
|---|---:|---|---|
| prepareStructuredTextForRun | 0→1 | 原矢量执行前复用实际去字输入 | 59@948e1d76 |
| prepareStructuredTextInput | 0→1 | LaMa或确定性填底且保持蒙版外像素 | 40@948e1d76 |
| recognizeStructuredText | 0→1 | 本地OCR/取色/字体草稿 | 20@948e1d76 |
| structuredTextAvailability | 0→1 | 只读OCR/LaMa/字体可用性 | 14@948e1d76 |
| structuredTextRemovalMask | 0→1 | 已有文字/保护行的去字蒙版 | 37@948e1d76 |

### src/core/vectorRebuild/structuredTextExport.ts

原矢量导出子步骤：VectorRebuildPanel.exportStructured经action→beginTask(nodeId,boardId,vector)，guard核原候选/目标路径；parts_vector_pdf只导出已有文字图形，不启动外部程序。

| AST owner | 原→现 | 逐项目的/删除依据 | 来源行/提交 |
|---|---:|---|---|
| exportStructuredPdf | 0→1 | 核本机字体并导出真文字PDF | 6@948e1d76 |

### src/modules/agent/AgentRunFeed.tsx

原run的UI动作：只对原run停止/回答/复验；新增stop回调调用stopAgentRun，真正目标/节点账本由runtime持有，不生成新任务。

| AST owner | 原→现 | 逐项目的/删除依据 | 来源行/提交 |
|---|---:|---|---|
| RunMessage | 2→3 | 原run停止回调新增，2→3 | 101@3292f9e8, 108@13ae4fbc, 179@3292f9e8 |

### src/modules/canvas/BatchEnhancePopover.tsx

尺寸读取/调用已有批次：先只读imageDims再createEnhanceBatch，运行由enhanceBatchRuntime.beginTask和逐节点gatedFlight持有；只创建节点不算模型任务。

| AST owner | 原→现 | 逐项目的/删除依据 | 来源行/提交 |
|---|---:|---|---|
| BatchEnhancePopover | 0→1 | 每张源图尺寸async map | 37@948e1d76 |
| create | 0→1 | 准备尺寸/创建原放大节点和批次 | 41@948e1d76 |

### src/modules/canvas/NodeEditMenu.tsx

只创建节点：读实际尺寸/核当前画布后spawnEdit(enhanceLocal)，不自动运行；用户运行时才gatedFlight。旧applyEnhance已删除。

| AST owner | 原→现 | 逐项目的/删除依据 | 来源行/提交 |
|---|---:|---|---|
| EnhanceCard | 0→1 | 按倍率创建预选model的放大节点 | 206@df665859 |

### src/modules/canvas/QuickElementsPanel.tsx

现役拆件长命令：QuickElementsView.action显式beginTask(nodeId,job.boardId,quick)，取消/错误/endTask统一；recognize/local仍经action。P13拆外壳/View只变AST归属。

| AST owner | 原→现 | 逐项目的/删除依据 | 来源行/提交 |
|---|---:|---|---|
| QuickElementsPanel | 1→0 | 外壳/View拆分，原action owner改为QuickElementsView，beginTask归属不变。 | ebc74ea5 |
| QuickElementsView | 0→1 | 旧action从外壳移入View | 247@ebc74ea5 |
| local | 0→1 | 裁片/蒙版的action回调 | 318@13ae4fbc |
| recognize | 0→1 | 识别/命名的action回调 | 280@ebc74ea5 |

### src/modules/canvas/VectorRebuildPanel.tsx

现役矢量动作/显示回调：action/persistStructured/手动编辑/生成显式登记nodeId/boardId/vector；exportStructured经action；显示预览、开设置、存草稿不另登记。调节由VectorStructuredAdjustment原任务持有。

| AST owner | 原→现 | 逐项目的/删除依据 | 来源行/提交 |
|---|---:|---|---|
| VectorRebuildEditor | 9→10 | UI回调新增，实引擎动作仍走action/保存/调节任务 | 524@3292f9e8, 608@13ae4fbc, 715@13ae4fbc, 738@ebc74ea5, 748@13ae4fbc, 1384@P19 working tree, 1393@3292f9e8, 1452@948e1d76, 1455@13ae4fbc, 1457@13ae4fbc |
| exportStructured | 0→2 | PDF导出action及候选/路径guard | 840@948e1d76, 845@948e1d76 |

### src/modules/canvas/VectorStructuredText.tsx

独立OCR长动作；P19补漏：原recognize仅局部busy/AbortController。P19需经父VectorRebuildPanel.action持有nodeId/boardId/vector，父取消桥本地signal，失败/取消传播endTask，换源/卸载丢弃迟到。

| AST owner | 原→现 | 逐项目的/删除依据 | 来源行/提交 |
|---|---:|---|---|
| VectorStructuredText | 0→1 | 用户点击本地OCR/字体匹配，不可按只读环境豁免 | 19@P19 working tree |
| recognize | 0→1 | OCR主体经父action，保留本地取消/错误 | 19@P19 working tree |

### src/modules/canvas/parts/ExportStep.tsx

原quick导出入口：所有格式含SVG/PDF都经onAction→QuickElementsView.action持有sourceNodeId/boardId/quick；仅选格式，不新建执行器。

| AST owner | 原→现 | 逐项目的/删除依据 | 来源行/提交 |
|---|---:|---|---|
| ExportStep | 0→2 | SVG/PDF的两个onAction回调 | 40@13ae4fbc, 41@13ae4fbc |
| run | 0→1 | PSD/TIFF/RGB/CMYK/ZIP的onAction回调 | 22@ebc74ea5 |

### src/modules/canvas/parts/PartSheetTextControls.tsx

原quick文字入口：onAction由QuickElementsView.action提供，OCR/字体/LaMa还经partsText.task；采用候选/刷新组只更新原job。

| AST owner | 原→现 | 逐项目的/删除依据 | 来源行/提交 |
|---|---:|---|---|
| PartSheetTextControls | 0→2 | 备选文案贴框/字体候选的onAction回调 | 66@948e1d76, 69@2f6083eb |
| adopt | 0→1 | 采用已有去字候选并刷新组 | 38@13ae4fbc |

### src/modules/canvas/parts/PartTextColorControl.tsx

系统即时交互：EyeDropper.open等待用户原生取色，不做后台生成/批像素处理，无独立产物；更新原文字草稿，组刷新由父onAction。

| AST owner | 原→现 | 逐项目的/删除依据 | 来源行/提交 |
|---|---:|---|---|
| PartTextColorControl | 0→1 | 等待屏幕取色选择 | 23@13ae4fbc |

### src/modules/canvas/parts/PartTextControls.tsx

原quick文字兼容入口：所有OCR/字体/采用操作经父onAction→QuickElementsView.action；partsText.task保留job/revision/source，不新增生成命令。

| AST owner | 原→现 | 逐项目的/删除依据 | 来源行/提交 |
|---|---:|---|---|
| LegacyPartTextControls | 0→4 | 模式/备选OCR/候选/位图的4个onAction回调 | 45@2f6083eb, 54@948e1d76, 57@ebc74ea5, 64@13ae4fbc |
| adopt | 0→1 | 采用已有去字候选并可选刷新组 | 43@13ae4fbc |

### src/modules/canvas/parts/PartTextRepairStatus.tsx

原quick设置/结果动作：通过父onAction改原job或采用已有文字；模型按钮调用partsText.task，沿冻结模型/预算，组件不直接生成。

| AST owner | 原→现 | 逐项目的/删除依据 | 来源行/提交 |
|---|---:|---|---|
| PartTextRepairStatus | 0→2 | 补救策略/保留文字的两个onAction回调 | 22@948e1d76, 27@948e1d76 |

### src/modules/canvas/parts/PartsBatchPopover.tsx

逐件已登记批量文字：textMode→setPartTextMode→recognizeSheetPartText/task；refreshText→refreshPartText/task，每件task显式sourceNodeId/boardId/quick。浮层只串行调度，不重复登记整批。

| AST owner | 原→现 | 逐项目的/删除依据 | 来源行/提交 |
|---|---:|---|---|
| PartsBatchPopover | 0→2 | 批量文字模式/字体颜色的两个处理器 | 28@13ae4fbc, 29@ebc74ea5 |

### src/modules/canvas/parts/useEmptyPartTextFonts.ts

原quick自动补全：父onAction持有面板归属，refreshPartText逐件task；仅空字体一次补全，filling防重，不在每次渲染自动重试。

| AST owner | 原→现 | 逐项目的/删除依据 | 来源行/提交 |
|---|---:|---|---|
| useEmptyPartTextFonts | 0→1 | 自动空字体补全onAction回调 | 16@ebc74ea5 |

## 验证与证据

- baseline.log / baseline.exit：根目录原测试的真实失败。
- inventory/：基线AST完整枚举；final-inventory/：最终源码重新枚举。
- inventory-diff.json / inventory-diff-final.json：基线及最终精确差异。
- audit-notes.cjs：逐文件/函数人工判断，audit-decisions.json：逐项依据和源码SHA/提交。
- run-task-coverage.json：拟替换 scripts/run-task-coverage.json；保留已有键顺序，只更正核实差异并补modules理由。
- validation.log / validation.json：未改测试字节在源TS隔离副本运行的结果，根代理仍须在真实根目录复跑。

未执行真实模型、OCR、原生GUI或全套回归；本任务验证范围为AST合同、归属调用链和原测试。

## Comfy候选撤回事件与最终边界

根代理通知独立审查复现真实 Windows junction 换入/换出竞态，拒绝先前的本机恢复候选。本分任务未自行复现该竞态。服务、runner、types、ComfyNode已逐字归一换行核对，全部恢复HEAD基线；comfyOutput.ts保留readLocalComfyImage/Video公开签名，在取消检查后明确拒绝本机读取，缺少安全原生接口时不读文件。最终AST无新增Comfy异步键。此前新增2键及3键数量增量、3条模块理由已从最终候选删除。旧证据隔离在withdrawn-comfy-candidate/并标记撤回，事件见withdrawn-comfy-event.json，最终源码核验见final-comfy-boundary.json。原AST清单测试通过不能视作安全验收通过，撤回候选不算最终已实现。

## 最终实际验证结果

原测试逐字节一致，隔离源码副本退出 **0**：**1922 个异步入口、264 个长任务标记/账本、34 个 beginTask 归属合同、8 类重开映射及 RUNNERS 全表通过**。分别删除新增Worker键与新增OCR async键，两项反向检查均在原精确断言退出 **1**。审计和验证源码SHA一致；测试本体SHA256：`6b1bb6ee54125a9f0bc3959ec7d628be956b67bda95a209b90901cf8ff9a04ce`。

本次临时纯源码副本已清理（10,164,880字节），无依赖副本、构建目录或链接点；保留候选/逐项报告/日志。根代理仍负责在真实根目录应用最终候选和复跑。

## 根端独立验收

最终清单已在真实工作区运行原测试，exit 0（1922/264/34/8）；见 logs/final-current-run-task-coverage.log。原测试本体未改。候选运行期间的隔离路径已按约定清理，必要负面控制输出完整保留在 coverage-validation.json。
