# 全仓模块审计

逐个执行点、行号与函数名见 [long-task-inventory.json](long-task-inventory.json)，全部异步入口见 [async-inventory.json](async-inventory.json)。本表解释登记、继承或排除依据；不是每个后端均做真实生成的声明。

| 模块 | 命中入口/账本 | 登记与归属/跳转/通知策略 |
| --- | --- | --- |
| src/core/agentEngine.ts | agentLoop · trackRunCommand<br>agentLoop · chatStream<br>agentLoop · beginTask<br>agentLoop · generateImage<br>agentLoop · generateVideo<br>maybeCompressHistory · chatStream<br>sendSideChat · trackRunCommand<br>stream · chatStream | 助手对话/规划循环为全局 assistant 任务；实际生图/生视频另登记真实生成节点，归属与信号冻结。历史摘要为当前对话内部步骤。 |
| src/core/agentRuntime/aguiAdapter.ts | assertProjectionSource · 账本:tasks | 原Runtime的集合/回执/投影校验或调度内部账本，非独立媒体命令；实际规划/审核/目标调度和画布节点执行已有统一登记。 |
| src/core/agentRuntime/contentReview.ts | reviewAgentText · trackRunCommand<br>reviewAgentText · chatStream | 正文审核单独登记原 task.nodeId/run.boardId；服务调用为审核子步骤。 |
| src/core/agentRuntime/goalRecovery.ts | <模块> · 账本:running | 原恢复协调器内部 running 去重表；只读原 job 查询和回执核对，再进入已登记的目标调度/节点执行；自动恢复监控不是新的付费生成命令。 |
| src/core/agentRuntime/goalSupervisorHost.ts | <模块> · 账本:flights<br>callModel · chatStream<br>continueAgentGoalSupervision · trackRunCommand | 目标调度登记全局 assistant；恢复/规划/质量工具在原调度链内，节点执行仍经主 runner。 |
| src/core/agentRuntime/groupedOutputConsumers.ts | groupedScope · 账本:tasks | 原Runtime的集合/回执/投影校验或调度内部账本，非独立媒体命令；实际规划/审核/目标调度和画布节点执行已有统一登记。 |
| src/core/agentRuntime/incrementalPlan.ts | planAgentIncrementalChange · 账本:tasks | 原Runtime的集合/回执/投影校验或调度内部账本，非独立媒体命令；实际规划/审核/目标调度和画布节点执行已有统一登记。 |
| src/core/agentRuntime/inputRebind.ts | <模块> · 账本:pending | 原Runtime的集合/回执/投影校验或调度内部账本，非独立媒体命令；实际规划/审核/目标调度和画布节点执行已有统一登记。 |
| src/core/agentRuntime/outputConsumerReceipts.ts | agentGroupCascadeProjection · 账本:pending | 原Runtime的集合/回执/投影校验或调度内部账本，非独立媒体命令；实际规划/审核/目标调度和画布节点执行已有统一登记。 |
| src/core/agentRuntime/projectCheckpoint.ts | validateAgentProjectCheckpointReceipt · 账本:tasks | 原Runtime的集合/回执/投影校验或调度内部账本，非独立媒体命令；实际规划/审核/目标调度和画布节点执行已有统一登记。 |
| src/core/agentRuntime/runtime.ts | <模块> · 账本:controllers<br><模块> · 账本:running<br>proposeAgentGoal · trackRunCommand<br>proposeAgentGoal · chatStream<br>startAgentFilmPost · trackRunCommand | 自主规划为全局 assistant 任务；正文/媒体执行继承 runCanvasTaskNode→gatedFlight；助手后期登记绑定 director 节点；controllers/running 为原执行账本，不新增提交。 |
| src/core/agentRuntime/staticTextAdoption.ts | <模块> · 账本:pending | 原Runtime的集合/回执/投影校验或调度内部账本，非独立媒体命令；实际规划/审核/目标调度和画布节点执行已有统一登记。 |
| src/core/aiWire.ts | buildReferencedWirePlan · trackRunCommand<br>buildReferencedWirePlan · chatStream<br>buildWirePlan · trackRunCommand<br>buildWirePlan · chatOnce | 节点尚未创建的方案规划为全局 assistant，查看创作助手；实际落图/执行仍走原画布命令。 |
| src/core/artboard.ts | exportArtboard · trackRunCommand | 画板导出登记组节点/原画布；内部渲染按同一命令处理。历史工作台未重新开放。 |
| src/core/backgroundSession.ts | <模块> · 账本:sessions | 视图会话缓存，不执行命令；在途接回，精细蒙版/关键词抠图保留未采用候选，最多24个闲置视图。 |
| src/core/canvasTask/execution.ts | <模块> · 账本:running<br>syncCanvasPlanJobs · jobCenter投影 | 持久画布方案经 jobCenter 投影 sourceNodeId/boardId，实际分支走 runCanvasTaskNode；paused 映射 cancelled，failed/unknown 映射失败。 |
| src/core/canvasTask/runnerPolicy.ts | <模块> · 账本:flights | 主 runner 的去重 flights，继承 gatedFlight 的真实节点任务，不另造一份任务。 |
| src/core/comfyRuntime.ts | chooseComfyDirectory · 原生命令:comfy_launcher_discover<br>launchComfy · trackRunCommand<br>launchComfy · 原生命令:comfy_launcher_discover<br>launchComfy · 原生命令:comfy_launch_direct | 显式 ComfyUI 启动登记全局任务，查看 ComfyUI 设置；后台心跳/目录发现不是用户长命令。 |
| src/core/directorAnalysis.ts | breakdownPrompt · trackRunCommand<br>breakdownPrompt · chatOnce | 提示词拆解登记原导演项目，纯确定性质量/连续性检查不另建任务。 |
| src/core/directorDelivery.ts | renderDirectorDelivery · trackRunCommand<br>renderDirectorDelivery · renderToMp4 | 正式成片交付按 projectId 登记；调用者已有任务时同节点合并，保留原交付守卫。 |
| src/core/directorEngine.ts | splitScript · trackRunCommand<br>splitScript · chatOnce<br>analyzeSegmentsWithLLM · trackRunCommand<br>analyzeSegmentsWithLLM · chatOnce<br>refineSegmentPrompts · trackRunCommand<br>refineSegmentPrompts · chatOnce | 拆剧本、精读分段、Skill精炼登记 projectId→director，批内错误逐条进中心但仅合并一次通知。 |
| src/core/directorExport.ts | dialogueFirstStrategy · trackRunCommand<br>videoFirstStrategy · trackRunCommand<br>generateAudioTrack · trackRunCommand<br>generateAudioTrack · generateAudio | 配音生成、对白时长调整、视频优先检查按 projectId 登记导演节点；底层音频生成和解码为同命令步骤。 |
| src/core/directorPackageExport.ts | exportH3Package · jobCenter.begin<br>exportH3Package · chatOnce | 项目包导出原 jobCenter 持有；内部双语文本、文件归档是同一命令。 |
| src/core/directorQuality.ts | probeAsset · 原生命令:media_probe | 媒体探测适配，继承 PostStation 成片检查 jobCenter 或生成交付的父任务；不把每个媒体文件的 ffprobe 另作完成通知。 |
| src/core/directorQueue.ts | runPinnedComfy · runComfyTemplate<br>executeImageTake · generateImage<br>executeVideoTake · generateVideo<br>runBatch · jobCenter.begin<br>executePostProcess · trackRunCommand<br>executePostProcess · runComfyTemplate<br>runBatchPostProcess · trackRunCommand<br>runBatchPostProcess · executePostProcess<br>runBatchUpscale · trackRunCommand<br>runBatchUpscale · executePostProcess | 原生成批次 jobCenter；单段生成/接力继承该批次。后处理、批量后处理、批量高清经 trackRunCommand，嵌套在同 director 节点合并终态和错误。 |
| src/core/directorRender.ts | renderToMp4 · 原生命令:media_render<br>cancelRender · 原生命令:media_render_cancel | FFmpeg/浏览器渲染适配器；调用方 directorDelivery、MVStation、editingExport、runTailSequence 均已登记，不单独重复登记媒体编码。 |
| src/core/elementFlat.ts | <模块> · 账本:running<br>flatElementsToCanvas · beginTask<br>flatElementsToCanvas · generateImage | 单件视图重绘显式 nodeId/originBoard，含逐件进度；旧 core API 当前没有独立二级界面，仅定位原节点。 |
| src/core/elementSplit.ts | analyzeElements · trackRunCommand<br>analyzeElements · chatStream<br>splitElementsToCanvas · beginTask<br>splitElementsToCanvas · generateImage<br>composeLayerGroup · trackRunCommand | 旧元素识别/分层及图层合成登记原图/组节点；原UI已收敛到快速拆件/海报，此兼容API不虚构可重开旧面板。 |
| src/core/imageInfo.ts | <模块> · 账本:pending | 图片解码/尺寸 promise 缓存，非用户后台命令；调用它的生成、编辑和矢量任务已登记。 |
| src/core/nodeEdit.ts | <模块> · 账本:mediaScopes<br>mediaCommand · beginTask<br>redrawElementImageInner · generateImage<br>retouchElementTextInner · generateImage<br>applyInpaintInner · generateImage<br>applyOutpaintInner · generateImage<br>applyEnhanceInner · generateImage | mediaCommand 统一登记原节点/画布，mediaMode/editView 决定重开；裁剪/宫格/标记/高清/重绘/扩图均共用此路径。 |
| src/core/photoshopBridge/modelWorker.ts | createPhotoshopModelWorker · 账本:flights | Photoshop 桥 Worker 会话，prepare/confirm 复用持久 canvasTask 与真实生成节点；轮询本身不提交生成，不单独完成提醒。 |
| src/core/planarSheet.ts | <模块> · 账本:running<br>generatePlanarSheet · beginTask<br>generatePlanarSheet · acquireSlot<br>generatePlanarSheet · generateImage | 平面稿原入口 ownerId/origin 显式登记 planar，重开查原 sourceNodeId 下最新真实结果；失败显式终态，拒绝生成静默取消。 |
| src/core/poster/ming.ts | decomposePoster · runComfyTemplate | 海报 pipeline 或 PosterRebuildPanel action 持有 poster 任务；规划/MING/Qwen/蒙版是该命令的子步骤，保持原画布归属。 |
| src/core/poster/pipeline.ts | <模块> · 账本:tasks<br>register · beginTask | 海报 pipeline 或 PosterRebuildPanel action 持有 poster 任务；规划/MING/Qwen/蒙版是该命令的子步骤，保持原画布归属。 |
| src/core/poster/planner.ts | run · chatStream | 海报 pipeline 或 PosterRebuildPanel action 持有 poster 任务；规划/MING/Qwen/蒙版是该命令的子步骤，保持原画布归属。 |
| src/core/poster/qwen21.ts | runPosterQwen · runComfyTemplate | 海报 pipeline 或 PosterRebuildPanel action 持有 poster 任务；规划/MING/Qwen/蒙版是该命令的子步骤，保持原画布归属。 |
| src/core/productionTools.ts | productionRun · 原生命令:production_run<br>losslessVideo · productionRun | 原生生产协议适配器；现役蒙版、海报、局部修订均由调用方登记。无损视频属于 LocalRevisionPanel；不以服务层反向依赖 store。 |
| src/core/quickElements.ts | <模块> · 账本:tasks<br>planQuickElements · beginTask<br>planQuickElements · chatStream<br>runQuickElements · beginTask<br>runQuickElements · acquireSlot<br>runQuickElements · generateImage | 识别和逐件队列显式登记 sourceNodeId/boardId/quick，部分失败汇总，原草稿保存候选和进度。 |
| src/core/runControl.ts | trackRunCommand · beginTask | 唯一运行账本、代际信号、嵌套合并、终态/查看状态与通知聚合；信号量为内部子步骤。 |
| src/core/runner.ts | localizePrompt · chatOnce<br>runImageGen · generateImage<br>onCancel · 原生命令:enhance_cancel<br>runEnhanceLocal · 原生命令:enhance_cancel<br>runEnhanceLocal · 原生命令:enhance_upscale<br>onCancel · 原生命令:vectorize_cancel<br>runModelCompare · runNodeBatch<br>runBatchPrompts · runNodeBatch<br>runBatchImages · runNodeBatch<br>runVideoGen · generateVideo<br>runTailSequence · registeredNodeCommand<br>runTailSequence · runNodeBatch<br>stitchTailClips · 原生命令:media_probe<br>stitchTailClips · renderToMp4<br>runComfy · runComfyTemplate<br>sendChat · registeredNodeCommand<br>sendChat · chatStream<br>llmTextTransform · trackRunCommand<br>llmTextTransform · chatPromptResult<br>runLlmText · chatStream<br>runLlmText · chatPromptResult<br>runRelight · generateImage<br>runMultiAngle · generateImage<br>genCharDeliverable · generateImage<br>runCharCard · chatStream<br>regenCharDeliverable · registeredNodeCommand<br>analyzeEcom · registeredNodeCommand<br>analyzeEcom · chatStream<br>generateEcom · registeredNodeCommand<br>generateEcom · generateImage<br>stitchEcomResult · registeredNodeCommand<br>regenEcomSlide · registeredNodeCommand<br>regenEcomSlide · generateImage<br>refineStory · registeredNodeCommand<br>refineStory · chatOnce<br>runStoryboard · chatOnce<br>runAudioGen · generateAudio<br>registeredNodeCommand · beginTask<br>runNodeBatch · beginTask<br>gatedFlight · beginTask<br>gatedFlight · acquireSlot<br>gated · gatedFlight<br>runCanvasTaskNode · gatedFlight<br>runAllFlows · beginTask | RUNNERS 14 类经 gatedFlight；直接分阶段命令经 registeredNodeCommand；多模型/提示词/参考图/连拍与整画布批次经 batchNodes 汇总。归属原节点/原画布，scene 打开合成，其余为节点参数界面。 |
| src/core/sceneComposite/fusion.ts | <模块> · 账本:pending<br>fuseSceneBackground · beginTask<br>fuseSceneBackground · acquireSlot<br>fuseSceneBackground · generateImage | 场景识别、单面校准、背景融合、最终输出显式登记 scene；渲染 Worker 为该任务/实时预览内部步骤，不逐帧生成完成通知。 |
| src/core/sceneComposite/render.ts | render · Worker<br>workerRender · Worker | 场景识别、单面校准、背景融合、最终输出显式登记 scene；渲染 Worker 为该任务/实时预览内部步骤，不逐帧生成完成通知。 |
| src/core/sceneComposite/runtime.ts | sceneVision · chatStream<br>refineSceneSurface · beginTask<br>refineSceneSurface · acquireSlot<br>analyze · beginTask<br>analyze · acquireSlot<br>compose · beginTask<br>compose · acquireSlot | 场景识别、单面校准、背景融合、最终输出显式登记 scene；渲染 Worker 为该任务/实时预览内部步骤，不逐帧生成完成通知。 |
| src/core/services/llm.ts | chatOnce · chatStream<br>chatPromptResult · chatStream | 纯协议/原生适配层，继承调用方的 runControl 信号和归属；不直接读写 store 或另建重复任务。入口和调用方详见报告表格。 |
| src/core/services/localAsr.ts | transcribeLocal · 原生命令:local_asr_transcribe | 纯协议/原生适配层，继承调用方的 runControl 信号和归属；不直接读写 store 或另建重复任务。入口和调用方详见报告表格。 |
| src/core/services/mcpClient.ts | <模块> · 账本:sessions | 纯协议/原生适配层，继承调用方的 runControl 信号和归属；不直接读写 store 或另建重复任务。入口和调用方详见报告表格。 |
| src/core/services/posterLocal.ts | run · 原生命令:poster_local | 纯协议/原生适配层，继承调用方的 runControl 信号和归属；不直接读写 store 或另建重复任务。入口和调用方详见报告表格。 |
| src/core/services/videoGen.ts | prepareRemoteVideoSubmission · generateVideo | 纯协议/原生适配层，继承调用方的 runControl 信号和归属；不直接读写 store 或另建重复任务。入口和调用方详见报告表格。 |
| src/core/skillAnalyzer.ts | analyzeSkillMeta · trackRunCommand<br>analyzeSkillMeta · chatOnce | Skill 分型分析登记全局 skills；查看原 Skill 管理器。 |
| src/core/skillEngine.ts | runSkill · llmTextTransform | 调用已登记的 llmTextTransform，继承当前选中节点/画布；无节点时为全局提示词工具。 |
| src/core/stores/localAsrStore.ts | install · beginTask<br>install · 原生命令:local_asr_install | 语音模型安装登记全局 asr，进度和原生取消联动；查看原语音识别设置。 |
| src/core/stores/vectorPartsStore.ts | verify · beginTask<br>install · beginTask | 部件模型安装/完整校验登记全局 vectorParts，进度和原生取消联动；缓存探活/状态读取不是独立长命令。 |
| src/core/studio/directorAgent.ts | compressDirectorHistory · chatOnce<br>runDirector · chatStream<br>runVisualReview · chatStream | 导演台已有 jobCenter.begin（制图、MV、微参考）或上层工位 jobCenter 持有（导演、审片、翻译、局修）；本轮新增独立编辑导出/中文稿登记。归属 projectId 映射原导演节点，重开原工位。 |
| src/core/studio/editingExport.ts | exportEditingProject · trackRunCommand<br>exportEditingProject · 原生命令:media_probe<br>exportEditingProject · 原生命令:production_run<br>exportTitleEditingProject · renderToMp4<br>exportTitleEditingProject · 原生命令:media_probe<br>exportTitleEditingProject · 原生命令:production_run | 导演台已有 jobCenter.begin（制图、MV、微参考）或上层工位 jobCenter 持有（导演、审片、翻译、局修）；本轮新增独立编辑导出/中文稿登记。归属 projectId 映射原导演节点，重开原工位。 |
| src/core/studio/h3Authoring.ts | draftEnglishH3 · chatStream | 导演台已有 jobCenter.begin（制图、MV、微参考）或上层工位 jobCenter 持有（导演、审片、翻译、局修）；本轮新增独立编辑导出/中文稿登记。归属 projectId 映射原导演节点，重开原工位。 |
| src/core/studio/h3Bilingual.ts | generateZhReview · trackRunCommand<br>generateZhReview · chatOnce | 导演台已有 jobCenter.begin（制图、MV、微参考）或上层工位 jobCenter 持有（导演、审片、翻译、局修）；本轮新增独立编辑导出/中文稿登记。归属 projectId 映射原导演节点，重开原工位。 |
| src/core/studio/imageStudio.ts | <模块> · 账本:runningProjects<br>runImageStudio · jobCenter.begin<br>runImageStudio · runComfyTemplate<br>runImageStudio · generateImage | 导演台已有 jobCenter.begin（制图、MV、微参考）或上层工位 jobCenter 持有（导演、审片、翻译、局修）；本轮新增独立编辑导出/中文稿登记。归属 projectId 映射原导演节点，重开原工位。 |
| src/core/studio/jobCenter.ts | <模块> · beginTask | 导演项目 projectId 映射到原 director 节点及画布；画布投影可传 nodeId/boardId；无节点的任务为全局任务，查看原任务中心。 |
| src/core/studio/localRevision.ts | generateReplacement · generateVideo | 导演台已有 jobCenter.begin（制图、MV、微参考）或上层工位 jobCenter 持有（导演、审片、翻译、局修）；本轮新增独立编辑导出/中文稿登记。归属 projectId 映射原导演节点，重开原工位。 |
| src/core/studio/microRef.ts | ensureMicroReference · jobCenter.begin | 导演台已有 jobCenter.begin（制图、MV、微参考）或上层工位 jobCenter 持有（导演、审片、翻译、局修）；本轮新增独立编辑导出/中文稿登记。归属 projectId 映射原导演节点，重开原工位。 |
| src/core/studio/mvEngine.ts | analyzeMusic · jobCenter.begin<br>generateRegion · jobCenter.begin<br>generateRegion · generateImage<br>generateRegion · runComfyTemplate<br>generateRegion · generateVideo | 导演台已有 jobCenter.begin（制图、MV、微参考）或上层工位 jobCenter 持有（导演、审片、翻译、局修）；本轮新增独立编辑导出/中文稿登记。归属 projectId 映射原导演节点，重开原工位。 |
| src/core/vectorRebuild/runner.ts | <模块> · 账本:inflight<br>run · beginTask<br>run · acquireSlot<br>run · 原生命令:enhance_cancel<br>run · 原生命令:enhance_upscale<br>run · 原生命令:vectorize_cancel | 矢量引擎/导出适配，真实执行登记 vector，保存/手动编辑/导出由父面板 action 登记；失败和取消写入同一终态。 |
| src/core/vectorRebuild/smartExport.ts | exportSmartVector · 原生命令:vector_export | 矢量引擎/导出适配，真实执行登记 vector，保存/手动编辑/导出由父面板 action 登记；失败和取消写入同一终态。 |
| src/core/vectorRebuild/smartNative.ts | invokeSmartVector · 原生命令:vectorize_image | 矢量引擎/导出适配，真实执行登记 vector，保存/手动编辑/导出由父面板 action 登记；失败和取消写入同一终态。 |
| src/core/vectorRebuild/structured/client.ts | <模块> · 账本:workers<br>entryFor · Worker | 真实 Worker/并行拟合会话，继承 vectorRebuild runner 或 VectorStructuredAdjustment 已登记任务；关闭不重复启动，显式取消沿原 Worker 信号。 |
| src/core/vectorRebuild/structured/parallelFit.ts | fitter · Worker | 真实 Worker/并行拟合会话，继承 vectorRebuild runner 或 VectorStructuredAdjustment 已登记任务；关闭不重复启动，显式取消沿原 Worker 信号。 |
| src/core/voiceChat.ts | speak · generateAudio | 持续语音通话内部 ASR/TTS 流，已有听取/识别/播报状态和中止生命周期；不是每句一项后台命令。独立 AI 整理在 voiceDraft 登记；独立配音在 runner/directorExport 登记。 |
| src/core/voiceDraft.ts | correctVoiceText · trackRunCommand<br>correctVoiceText · chatStream | 离散语音整理登记全局 assistant，查看回到创作助手原草稿审阅。 |
| src/modules/assets/assetDragPreview.ts | <模块> · 账本:pending | 缩略图/拖拽预览 promise 缓存，不是用户提交的后台命令；无模型生成或独立结果跳转。 |
| src/modules/canvas/EditPanels.tsx | VectorizeConfigPanel · 原生命令:vector_export_apps<br>exportResult · beginTask | 现役画布长动作已显式 beginTask/trackRunCommand，冻结 nodeId/boardId 与对应 editor；关闭仅收起，终态/取消统一收口，原草稿或未采用候选供重开。 |
| src/modules/canvas/PosterRebuildPanel.tsx | action · beginTask | 现役画布长动作已显式 beginTask/trackRunCommand，冻结 nodeId/boardId 与对应 editor；关闭仅收起，终态/取消统一收口，原草稿或未采用候选供重开。 |
| src/modules/canvas/PrecisionCutout.tsx | run · beginTask<br>run · productionRun | 现役画布长动作已显式 beginTask/trackRunCommand，冻结 nodeId/boardId 与对应 editor；关闭仅收起，终态/取消统一收口，原草稿或未采用候选供重开。 |
| src/modules/canvas/ProductionPanel.tsx | exportCmyk · productionRun<br>ProductionPanel · productionRun | 历史平面设计工作台内部组件，DesignTools 已无生产入口（src 无其它导入）；不是现役用户命令。保留旧源码，不重新开放该工作台。 |
| src/modules/canvas/QuickElementsPanel.tsx | action · beginTask | 现役画布长动作已显式 beginTask/trackRunCommand，冻结 nodeId/boardId 与对应 editor；关闭仅收起，终态/取消统一收口，原草稿或未采用候选供重开。 |
| src/modules/canvas/SemanticCutoutCard.tsx | run · beginTask | 现役画布长动作已显式 beginTask/trackRunCommand，冻结 nodeId/boardId 与对应 editor；关闭仅收起，终态/取消统一收口，原草稿或未采用候选供重开。 |
| src/modules/canvas/SmartCanvas.tsx | exportLayerGroupAs · trackRunCommand | 现役画布长动作已显式 beginTask/trackRunCommand，冻结 nodeId/boardId 与对应 editor；关闭仅收起，终态/取消统一收口，原草稿或未采用候选供重开。 |
| src/modules/canvas/VectorRebuildPanel.tsx | VectorRebuildEditor · 原生命令:vector_export_apps<br>action · beginTask<br>persistStructured · beginTask<br>commitManual · beginTask | 现役画布长动作已显式 beginTask/trackRunCommand，冻结 nodeId/boardId 与对应 editor；关闭仅收起，终态/取消统一收口，原草稿或未采用候选供重开。 |
| src/modules/canvas/VectorStructuredAdjustment.tsx | run · beginTask | 现役画布长动作已显式 beginTask/trackRunCommand，冻结 nodeId/boardId 与对应 editor；关闭仅收起，终态/取消统一收口，原草稿或未采用候选供重开。 |
| src/modules/director/ThreeDPage.tsx | runAi · jobCenter.begin<br>runAi · chatOnce | 3D AI 布景登记 projectId→director；只缓存AI文本/忙态，不接管StageEngine/DOM生命周期。录制继承 MotionPanel/jobCenter。 |
| src/modules/director/threed/MotionPanel.tsx | record · jobCenter.begin | 工位长动作通过 jobCenter.begin 登记 projectId/segmentId；useBackgroundSession 持有在途视图，重开原工位/片段；终态由统一桥接发布。 |
| src/modules/shell/Titlebar.tsx | analyze · trackRunCommand<br>analyze · chatStream | 报错分析登记全局 errors；RunningNodes 仅展示统一账本和最近30项，不持有新生成。 |
| src/modules/studio/characters/MaterialStation.tsx | identify · trackRunCommand<br>identify · chatStream | 素材识图填写登记 projectId→director，视图会话接回在途忙态；结果仍更新原项目定义。 |
| src/modules/studio/director/AIDirectorStation.tsx | send · jobCenter.begin<br>runTask · jobCenter.begin | 工位长动作通过 jobCenter.begin 登记 projectId/segmentId；useBackgroundSession 持有在途视图，重开原工位/片段；终态由统一桥接发布。 |
| src/modules/studio/h3/H3AuthoringPanel.tsx | generate · jobCenter.begin | 工位长动作通过 jobCenter.begin 登记 projectId/segmentId；useBackgroundSession 持有在途视图，重开原工位/片段；终态由统一桥接发布。 |
| src/modules/studio/h3/H3Station.tsx | run · jobCenter.begin | 工位长动作通过 jobCenter.begin 登记 projectId/segmentId；useBackgroundSession 持有在途视图，重开原工位/片段；终态由统一桥接发布。 |
| src/modules/studio/h3/LocalRevisionPanel.tsx | execute · jobCenter.begin | 工位长动作通过 jobCenter.begin 登记 projectId/segmentId；useBackgroundSession 持有在途视图，重开原工位/片段；终态由统一桥接发布。 |
| src/modules/studio/mv/MVStation.tsx | doExport · jobCenter.begin<br>doExport · renderToMp4 | 工位长动作通过 jobCenter.begin 登记 projectId/segmentId；useBackgroundSession 持有在途视图，重开原工位/片段；终态由统一桥接发布。 |
| src/modules/studio/post/AudioSetup.tsx | task · trackRunCommand | 音频上传/参考提取/配音外层登记 projectId/segmentId，busy接回；内层generateAudioTrack同节点合并。 |
| src/modules/studio/post/PostStation.tsx | run · jobCenter.begin<br>doProbe · jobCenter.begin | 工位长动作通过 jobCenter.begin 登记 projectId/segmentId；useBackgroundSession 持有在途视图，重开原工位/片段；终态由统一桥接发布。 |
| src/modules/studio/scripts/SegmentWriter.tsx | act · jobCenter.begin | 工位长动作通过 jobCenter.begin 登记 projectId/segmentId；useBackgroundSession 持有在途视图，重开原工位/片段；终态由统一桥接发布。 |
| src/ui/PromptAiTools.tsx | runPromptAiOp · llmTextTransform | 调用 llmTextTransform/Skill，均继承 runner 中的提示词工具登记；无需在UI复制第二份引擎。 |
| src/ui/Thumb.tsx | <模块> · 账本:pending | 缩略图/拖拽预览 promise 缓存，不是用户提交的后台命令；无模型生成或独立结果跳转。 |
| src/ui/VideoThumb.tsx | <模块> · 账本:pending | 缩略图/拖拽预览 promise 缓存，不是用户提交的后台命令；无模型生成或独立结果跳转。 |
