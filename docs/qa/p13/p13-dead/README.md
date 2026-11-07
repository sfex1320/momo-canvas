# P13-W13 冗余代码清理

源码清理完成，类型检查与构建均退出 0。完整 151 项对照有 1 项计时差异，严格“逐项完全相同”未达成；新增失败 0 项，原结果与配对复验证据均保留。

本轮由 Codex 本人执行，不使用其他 Agent/外部服务，不提交或推送，不修改测试断言。初始工作区已有 P13 修改；以给定树 `b5afa6673cbef38b7835831c3c8cd50e74a5c02e` 和任务开始快照保护，仅做本轮删除。没有读取其他工作区或 AppData，没有启动/重启/强杀 MOMO、收费模型调用、安装依赖或 Rust/Python 修改。

执行记录：

| 步骤 | 状态 |
| --- | --- |
| 读取项目指令；保存全仓摘要；核对基线树 | 已完成；src/scripts 与基线树内容一致（允许 CRLF/LF 差异） |
| 重新扫描及 A/B/C 引用核查 | 已完成：A 3、B 29、C 2；另列存疑导出 |
| 删除前 tsc / 构建 / 集成 | tsc 0；构建 0；集成 151/151，135 过/16 失败 |
| 应用白名单；删除后重新扫描直到没有新 A | 已应用；稳定性见 stability.json |
| 删除后 tsc / 构建 / 集成 | tsc 0；构建 0；集成 151/151，136 过/15 失败 |
| 12 个历史失败脚本交接 | 建议已逐项记录；脚本与清单保持不变 |

## 核实方法与删除依据

原 `work/build-cache/p13-dead/dead-scan.js` 的根路径写死到主仓；仅将 root 替换成本工作区 `src`，另存 `dead-scan-local.cjs` 重跑，未读取原主仓。原脚本和补充 AST 扫描都从 `src/main.tsx` 出发。初始 788 个 TS/TSX 文件、737 个可达、34 个非测试不可达；不可达只作候选。

补充核查：静态 import/export、字面 `import()`、`new URL('./x', import.meta.url)`、`new Worker(...)`；解析时剥离 `?worker/?raw` 等查询后缀，支持文件/目录 index；另外搜索 `import.meta.glob`、字符串拼接与脚本中的模块名数组。发现 Worker 均用固定 URL：字体、像素、场景渲染、结构化计算/渲染、调色板、并行 refit；无一指向 A 类。

文本范围是本工作区 `src、scripts、tools、integrations、uxp-bridge、src-tauri`，根目录配置与 `.codex/.claude/.github`；同时检查根目录其他文本。遍历不跟随 `node_modules` junction，不把 `work、docs、.git` 的历史副本作为现役入口。逐个查文件名/路径/导出名；同名持久化字段和历史说明逐项排除。命令示例（无命中并不独立构成删除证据）：

```powershell
node work/build-cache/p13-dead/dead-scan-local.cjs
node work/build-cache/p13-dead/audit.cjs before
rg -n --hidden -F -f work/build-cache/p13-dead/query-terms.txt src scripts tools integrations uxp-bridge src-tauri .codex .claude .github package.json tsconfig.json tsconfig.node.json vite.config.ts index.html
rg -n "import.meta.glob|\?worker|\?raw|new Worker|new URL" src scripts tools integrations uxp-bridge src-tauri vite.config.ts
```

| A 类文件（已删除） | 核查内容与排除项 |
| --- | --- |
| src/core/comfyBindings.ts | 路径/文件名与 suggestBindings、validateBindings、resolveSlotWrites、workflowFingerprint、markVerified 无消费者；workflowFingerprint 的其他命中为海报持久化字段，未改字段。现役模板/配方服务没有导入此旧纯映射层。 |
| src/core/directorQuick.ts | 路径/文件名与 QUICK_MODES、QUICK_TERM_LABELS、matchRecipeForMode、applyQuickMode、HARDWARE_TIERS、applyHardwareTier 无源/测试/工具/配置引用；仅历史方案提到它，当前导演台不走此快速模式模块。 |
| src/core/lnk.ts | 查 lnk 路径与 parseLnkTarget；其他 .lnk 命中均为文件扩展名或 Rust app_shortcuts 实现。ShortcutBar 用原生 inspect/启动链，未使用旧前端二进制解析器。 |

确认未使用的导出：先扫描具名导出函数/常量，再核对 56 行默认/聚合/别名导出声明；只删除无任何消费者的声明。未使用导出与其纯内部辅助代码按 AST 提供的原文范围删除，保留原换行，不重印/格式化整份文件。删除 `CHAR_PRESETS` 后仅它依赖的纯模板生成器一起删除。`FLAT_VIEW_LABEL` 仅被本轮删除的 `flatElementPrompt` 引用，随之删除。内部仍使用的导出不改成局部函数，不作“去 export”重构。两处具名 type import 清除孤立项会显示为整行 -/+；字节子序列与审核范围 SHA256 核对证明实际仅删除字符，没有增加逻辑。

| 修改文件 | 删除的导出 | 一并删除的辅助/孤立导入 |
| --- | --- | --- |
| src/core/aiPresets.ts | aiPresetById | — |
| src/core/backgroundSession.ts | forgetBackgroundSession | — |
| src/core/charPresets.ts | CHAR_PRESETS | presetPrompts、STUDIO、preset |
| src/core/codexBridge.ts | CODEX_IMAGE_MODEL | — |
| src/core/directorContinuity.ts | rebuildCapsule、capsuleStatusLabel | — |
| src/core/directorExport.ts | collectAudioUrls、generateSrt、generateShotList、generateProjectManifest | srtTime、csvField、deriveTimeline |
| src/core/directorPrompt.ts | H3_SECTION_LABELS、H3_META_LABELS、parseH3Prompt、promptSourceMap | — |
| src/core/directorRefs.ts | MEDIA_SEMANTIC_LABEL | — |
| src/core/directorTimeline.ts | reorderSegment、nudgeSegment、audioAssetUrls | useAssets |
| src/core/elementFlatPlan.ts | flatElementPrompt、FLAT_VIEW_LABEL | — |
| src/core/elementSplit.ts | ELEMENT_ROLE_LABEL | — |
| src/core/gridPresets.ts | presetForN | — |
| src/core/imageInfo.ts | exactRatio | gcd |
| src/core/localModelRegistry.ts | defaultLocalModelId | — |
| src/core/retry.ts | xfetchIdempotent | — |
| src/core/runControl.ts | RUN_EDITORS | — |
| src/core/services/webSearch.ts | canUseMiniMaxSearch | — |
| src/core/skillEngine.ts | variableOptions | SkillVariable |
| src/core/studio/imageStudio.ts | imageEngineStatus | — |
| src/core/studio/skillRoute.ts | isGenerationSkill、applySkillStack | SkillRunSnapshot |
| src/core/studio/videoSpec.ts | parseVideoSpecFromPrefix | — |
| src/core/utils.ts | fmtTime | — |
| src/modules/canvas/NodeShell.tsx | PortImageIn、PortVideoIn、PortAudioIn | — |
| src/modules/settings/SetUI.tsx | SetToggle | Switch |
| src/modules/settings/shared.tsx | IcEditSmall | — |

## B 类：本轮全部保留

“仅测试使用”包含从 QA 入口间接导入的整条旧模块链。表中列出代表测试与具体路径；不是凭入口扫描批量判死。

| 文件 | 测试引用 | 功能现状及建议 |
| --- | --- | --- |
| src/core/agentRuntime/audioCurrentUse.ts | scripts/test-agent-audio-current-use.mjs | 音频/目标继续、审阅或任务处置的业务模型仍在；这个旧宿主/评估模块未进入生产 import 图。 保留；另轮确认旧宿主与现役会话控制器的关系后决定是否整合或退役。 |
| src/core/agentRuntime/goalContinuationWindowHost.ts | scripts/test-agent-goal-continuation-window.mjs | 音频/目标继续、审阅或任务处置的业务模型仍在；这个旧宿主/评估模块未进入生产 import 图。 保留；另轮确认旧宿主与现役会话控制器的关系后决定是否整合或退役。 |
| src/core/agentRuntime/goalNegativeImageReconcile.ts | scripts/test-negative-image-reconcile.mjs | 音频/目标继续、审阅或任务处置的业务模型仍在；这个旧宿主/评估模块未进入生产 import 图。 保留；另轮确认旧宿主与现役会话控制器的关系后决定是否整合或退役。 |
| src/core/agentRuntime/knownInvalidContentReviewHost.ts | scripts/test-agent-known-invalid-content-review.mjs | 音频/目标继续、审阅或任务处置的业务模型仍在；这个旧宿主/评估模块未进入生产 import 图。 保留；另轮确认旧宿主与现役会话控制器的关系后决定是否整合或退役。 |
| src/core/agentRuntime/taskDispositionHost.ts | scripts/test-agent-task-disposition.mjs | 音频/目标继续、审阅或任务处置的业务模型仍在；这个旧宿主/评估模块未进入生产 import 图。 保留；另轮确认旧宿主与现役会话控制器的关系后决定是否整合或退役。 |
| src/core/agentRuntime/workflowTemplates.ts | scripts/qa/director-d1.tsx → AutonomousPanel.tsx | 音频/目标继续、审阅或任务处置的业务模型仍在；这个旧宿主/评估模块未进入生产 import 图。 保留；另轮确认旧宿主与现役会话控制器的关系后决定是否整合或退役。 |
| src/core/artboard.ts | scripts/qa/extraAudit.ts；scripts/test-canvas-drag-perf-runtime.mjs → DesignTools/ProductionPanel | 独立平面设计工作台入口已下线，源模块和旧版打印/刀线/交互回归仍在；持久化兼容字段保留。 本轮保留；建议以后将旧工作台测试与源码作为同一决策审阅，先确认现役导出覆盖。 |
| src/core/cutline.ts | scripts/qa/deep.tsx；scripts/test-canvas-drag-perf-runtime.mjs → ProductionPanel | 独立平面设计工作台入口已下线，源模块和旧版打印/刀线/交互回归仍在；持久化兼容字段保留。 本轮保留；建议以后将旧工作台测试与源码作为同一决策审阅，先确认现役导出覆盖。 |
| src/core/pngDpi.ts | scripts/qa/audit.ts；scripts/qa/extraAudit.ts → artboard.ts | 独立平面设计工作台入口已下线，源模块和旧版打印/刀线/交互回归仍在；持久化兼容字段保留。 本轮保留；建议以后将旧工作台测试与源码作为同一决策审阅，先确认现役导出覆盖。 |
| src/core/poster/repair.ts | scripts/test-poster-processing.mjs | 海报修复仍在；这里的纯蒙版函数仅由旧处理回归调用。 保留纯像素合同测试；不能凭旧入口不可达删除测试依赖。 |
| src/core/vectorRebuild/structured/index.ts | scripts/vector-structured-test-utils.mjs；scripts/test-vector-auto-hue.mjs；scripts/qa/svg-structure.mjs；scripts/qa/structured-simplify-utils.mjs；scripts/test-vector-structured-gradient-real.mjs | 结构化重绘/文字蒙版相关功能仍在；测试通过聚合导出或专门入口加载。 保留；聚合 index.ts 是多套现役回归的编译入口。 |
| src/core/vectorRebuild/textMask.ts | scripts/test-vector-text-mask.mjs | 结构化重绘/文字蒙版相关功能仍在；测试通过聚合导出或专门入口加载。 保留；聚合 index.ts 是多套现役回归的编译入口。 |
| src/modules/agent/AgentAssetReplacementControls.tsx | scripts/qa/director-d1.tsx；scripts/test-agent-current-output-selection.mjs；scripts/test-agent-initial-manual-video.mjs | 旧自主面板/控件没有生产入口；业务能力已走连续会话，但旧 UI 的独立 QA、订阅或合同回归仍直接/间接加载这些组件。 保留；后续可审阅旧 UI 退役和测试迁移，不能本轮单删依赖。 |
| src/modules/agent/AgentDesignControls.tsx | scripts/qa/director-d1.tsx | 旧自主面板/控件没有生产入口；业务能力已走连续会话，但旧 UI 的独立 QA、订阅或合同回归仍直接/间接加载这些组件。 保留；后续可审阅旧 UI 退役和测试迁移，不能本轮单删依赖。 |
| src/modules/agent/AgentDirectorControls.tsx | scripts/qa/director-d1.tsx；scripts/test-agent-director-controls.mjs | 旧自主面板/控件没有生产入口；业务能力已走连续会话，但旧 UI 的独立 QA、订阅或合同回归仍直接/间接加载这些组件。 保留；后续可审阅旧 UI 退役和测试迁移，不能本轮单删依赖。 |
| src/modules/agent/AgentGroupInputControls.tsx | scripts/test-canvas-drag-perf-runtime.mjs | 旧自主面板/控件没有生产入口；业务能力已走连续会话，但旧 UI 的独立 QA、订阅或合同回归仍直接/间接加载这些组件。 保留；后续可审阅旧 UI 退役和测试迁移，不能本轮单删依赖。 |
| src/modules/agent/AgentImageSizeControls.tsx | scripts/qa/director-d1.tsx | 旧自主面板/控件没有生产入口；业务能力已走连续会话，但旧 UI 的独立 QA、订阅或合同回归仍直接/间接加载这些组件。 保留；后续可审阅旧 UI 退役和测试迁移，不能本轮单删依赖。 |
| src/modules/agent/AgentInputControls.tsx | scripts/qa/director-d1.tsx；scripts/test-canvas-drag-perf-runtime.mjs | 旧自主面板/控件没有生产入口；业务能力已走连续会话，但旧 UI 的独立 QA、订阅或合同回归仍直接/间接加载这些组件。 保留；后续可审阅旧 UI 退役和测试迁移，不能本轮单删依赖。 |
| src/modules/agent/AgentPlanningReceipts.tsx | scripts/qa/director-d1.tsx → AutonomousPanel.tsx | 旧自主面板/控件没有生产入口；业务能力已走连续会话，但旧 UI 的独立 QA、订阅或合同回归仍直接/间接加载这些组件。 保留；后续可审阅旧 UI 退役和测试迁移，不能本轮单删依赖。 |
| src/modules/agent/AgentProjectCheckpointControls.tsx | scripts/qa/director-d1.tsx → AutonomousPanel.tsx；scripts/test-run-task-coverage.mjs → scripts/run-task-coverage.json | 旧自主面板/控件没有生产入口；业务能力已走连续会话，但旧 UI 的独立 QA、订阅或合同回归仍直接/间接加载这些组件。 保留；后续可审阅旧 UI 退役和测试迁移，不能本轮单删依赖。 |
| src/modules/agent/AgentRunCheckpoint.tsx | scripts/qa/director-d1.tsx → AutonomousPanel.tsx | 旧自主面板/控件没有生产入口；业务能力已走连续会话，但旧 UI 的独立 QA、订阅或合同回归仍直接/间接加载这些组件。 保留；后续可审阅旧 UI 退役和测试迁移，不能本轮单删依赖。 |
| src/modules/agent/AgentSeedControls.tsx | scripts/test-canvas-drag-perf-runtime.mjs | 旧自主面板/控件没有生产入口；业务能力已走连续会话，但旧 UI 的独立 QA、订阅或合同回归仍直接/间接加载这些组件。 保留；后续可审阅旧 UI 退役和测试迁移，不能本轮单删依赖。 |
| src/modules/agent/AgentSharedOutputControls.tsx | scripts/test-agent-current-output-selection.mjs；scripts/test-board-selectors.mjs；scripts/test-canvas-drag-perf-runtime.mjs | 旧自主面板/控件没有生产入口；业务能力已走连续会话，但旧 UI 的独立 QA、订阅或合同回归仍直接/间接加载这些组件。 保留；后续可审阅旧 UI 退役和测试迁移，不能本轮单删依赖。 |
| src/modules/agent/AgentStaticTextControls.tsx | scripts/test-canvas-drag-perf-runtime.mjs | 旧自主面板/控件没有生产入口；业务能力已走连续会话，但旧 UI 的独立 QA、订阅或合同回归仍直接/间接加载这些组件。 保留；后续可审阅旧 UI 退役和测试迁移，不能本轮单删依赖。 |
| src/modules/agent/AgentVideoDurationControls.tsx | scripts/qa/director-d1.tsx | 旧自主面板/控件没有生产入口；业务能力已走连续会话，但旧 UI 的独立 QA、订阅或合同回归仍直接/间接加载这些组件。 保留；后续可审阅旧 UI 退役和测试迁移，不能本轮单删依赖。 |
| src/modules/agent/AutonomousPanel.tsx | scripts/qa/director-d1.tsx | 旧自主面板/控件没有生产入口；业务能力已走连续会话，但旧 UI 的独立 QA、订阅或合同回归仍直接/间接加载这些组件。 保留；后续可审阅旧 UI 退役和测试迁移，不能本轮单删依赖。 |
| src/modules/canvas/DesignTools.tsx | scripts/qa/finishVisual.tsx；scripts/test-canvas-drag-perf-runtime.mjs | 独立平面设计工作台入口已下线，源模块和旧版打印/刀线/交互回归仍在；持久化兼容字段保留。 本轮保留；建议以后将旧工作台测试与源码作为同一决策审阅，先确认现役导出覆盖。 |
| src/modules/canvas/ProductionPanel.tsx | scripts/test-canvas-drag-perf-runtime.mjs；scripts/qa/finishVisual.tsx → DesignTools.tsx | 独立平面设计工作台入口已下线，源模块和旧版打印/刀线/交互回归仍在；持久化兼容字段保留。 本轮保留；建议以后将旧工作台测试与源码作为同一决策审阅，先确认现役导出覆盖。 |
| src/modules/studio/director/AIDirectorStation.tsx | scripts/test-run-task-coverage.mjs → scripts/run-task-coverage.json | 默认 AI 导演页由 SegmentWriter 接替；该旧工位仍被长任务覆盖清单显式登记。 保留；先由维护者决定同步退役该旧页和对应清单条目，本轮不改清单。 |

## C 类：存疑或受保护，保留

| 文件 | 疑点 |
| --- | --- |
| src/core/cursorCatalog.ts | 测试读取且维护生成脚本写入此路径；有非测试工具引用，不能判 A。 scripts/test-cursor-theme.mjs:4；scripts/qa/cursor-preview.mjs:54；scripts/import-cursor-icons.py:34 |
| src/core/vectorRebuild/strokeMeasure.ts | src 内测试直接 import；不符合“src 无引用”的 A 定义，也不归入仅 scripts 测试的 B。 src/core/vectorRebuild/strokeMeasure.test.ts:4 |

以下导出仅得到“没有跨文件字面命中”的线索，本轮保守保留；Agent/候选/迁移接口未追到足以安全删除的边界，存储 hook 的顶层创建可能有初始化语义。W18 文件遵照白名单排除，内部仍有使用的函数/常量也不删。

| 文件 | 导出 | 保留理由 |
| --- | --- | --- |
| src/core/agentRuntime/audioContract.ts | judgeAgentAudioTrackContract | Agent 宿主、会话持久化、候选投递或设置迁移等接口，本轮保守保留；不据静态扫描自动删除。 |
| src/core/agentRuntime/audioContract.ts | validAgentAudioContractBinding | Agent 宿主、会话持久化、候选投递或设置迁移等接口，本轮保守保留；不据静态扫描自动删除。 |
| src/core/agentRuntime/canvasBridge.ts | applyAgentCanvasMediaCommand | Agent 宿主、会话持久化、候选投递或设置迁移等接口，本轮保守保留；不据静态扫描自动删除。 |
| src/core/agentRuntime/canvasBridge.ts | prepareAgentCanvasRunCommand | Agent 宿主、会话持久化、候选投递或设置迁移等接口，本轮保守保留；不据静态扫描自动删除。 |
| src/core/agentRuntime/canvasBridge.ts | applyAgentCanvasRunCommand | Agent 宿主、会话持久化、候选投递或设置迁移等接口，本轮保守保留；不据静态扫描自动删除。 |
| src/core/agentRuntime/canvasBridge.ts | inspectAgentCanvas | Agent 宿主、会话持久化、候选投递或设置迁移等接口，本轮保守保留；不据静态扫描自动删除。 |
| src/core/agentRuntime/designDelivery.ts | agentDesignDeliveryActive | Agent 宿主、会话持久化、候选投递或设置迁移等接口，本轮保守保留；不据静态扫描自动删除。 |
| src/core/agentRuntime/designObjectProtocol.ts | AGENT_DESIGN_OBJECT_PROTOCOL | Agent 宿主、会话持久化、候选投递或设置迁移等接口，本轮保守保留；不据静态扫描自动删除。 |
| src/core/agentRuntime/goalPlan.ts | agentGoalSupervisorCost | Agent 宿主、会话持久化、候选投递或设置迁移等接口，本轮保守保留；不据静态扫描自动删除。 |
| src/core/agentRuntime/goalSupervisorHost.ts | agentPersistentGoalSnapshot | Agent 宿主、会话持久化、候选投递或设置迁移等接口，本轮保守保留；不据静态扫描自动删除。 |
| src/core/agentRuntime/incrementalPreview.ts | agentOutputRestoreImpactCurrent | Agent 宿主、会话持久化、候选投递或设置迁移等接口，本轮保守保留；不据静态扫描自动删除。 |
| src/core/agentRuntime/runtime.ts | reconcileAgentPublishedAssetReplacement | Agent 宿主、会话持久化、候选投递或设置迁移等接口，本轮保守保留；不据静态扫描自动删除。 |
| src/core/agentRuntime/runtime.ts | resumeAgentBibleWrapperReview | Agent 宿主、会话持久化、候选投递或设置迁移等接口，本轮保守保留；不据静态扫描自动删除。 |
| src/core/canvasTask/execution.ts | canvasCandidateUrl | Agent 宿主、会话持久化、候选投递或设置迁移等接口，本轮保守保留；不据静态扫描自动删除。 |
| src/core/comfySync/engine.ts | keepLocalCopy | Agent 宿主、会话持久化、候选投递或设置迁移等接口，本轮保守保留；不据静态扫描自动删除。 |
| src/core/comfySync/engine.ts | writeBackStateOf | Agent 宿主、会话持久化、候选投递或设置迁移等接口，本轮保守保留；不据静态扫描自动删除。 |
| src/core/stores/settingsStore.ts | defaultProtocol | Agent 宿主、会话持久化、候选投递或设置迁移等接口，本轮保守保留；不据静态扫描自动删除。 |
| src/core/studio/studioStore.ts | useStudioSession | Agent 宿主、会话持久化、候选投递或设置迁移等接口，本轮保守保留；不据静态扫描自动删除。 |
| src/core/vectorRebuild/structured/drawing.ts | bboxOf | W18 独占文件，仅记录；不修改。 |
| src/core/vectorRebuild/structured/drawing.ts | strokeSources | W18 独占文件，仅记录；不修改。 |
| src/core/vectorRebuild/structured/gradientRegions.ts | CONTINUOUS_GRADIENT_LIMITS | W18 独占文件，仅记录；不修改。 |
| src/core/vectorRebuild/structured/gradientRegions.ts | robustFit | W18 独占文件，仅记录；不修改。 |
| src/core/vectorRebuild/structured/optimize.ts | STRUCTURE_OPTIMIZE_LIMITS | W18 独占文件，仅记录；不修改。 |
| src/core/vectorRebuild/structured/optimize.ts | refitOptimizedPath | W18 独占文件，仅记录；不修改。 |

`core/types.ts`（包括 Legacy 类型）、`.codex/hooks/.claude/hooks` 空钩子、所有持久化字段以及 W18 指定的 optimize/gradientRegions/gradientPaint/colorMerge/raster/drawing 文件均未修改。完整分类、内部使用的导出和查阅位置见 [decisions.json](decisions.json)。

## 12 个历史失败脚本的建议（交维护者决定）

任务提到的 `docs/qa/p13/p13-integ/README.md` 与 `missing-fixtures.json` 未随本工作区提供；没有跨工作区查找。以下依据实际脚本、当前夹具和本轮运行。12 个脚本均未删除、未修改；没有证据表明应整体下线。建议恢复原夹具，不能用“少样本/新基线”掩盖旧门禁。

| 脚本 | 建议/功能 | 所需证据与替换影响 |
| --- | --- | --- |
| test-parts-clean.mjs | ① 保留：现役拆件去底色；严格旧算法/冻结候选与生产三方对照、宽断口与双衬底 IoU/孔洞门仍有价值。 | docs/qa/parts-workflow-20261104/p9b/r2/before/source/src/core/partsClean.ts；p9b/candidate/partsClean.ts；p9b/before/source/src/core/maskCanvas.ts。 work/build-cache/parts-fixtures/redraws/manifest.json、8 张透明重绘及 real-sheet-gongfu-sunburst.png 已在；冻结 .ts 缺失，不能改用当前生产源码冒充旧基线。 |
| test-parts-mask.mjs | ① 保留：自动/矩形/圆角/椭圆/正圆蒙版、背景提示和 Alpha 边界仍在；已有纯像素断言不应丢。 | work/build-cache/real-run/t6/notext-p02.png。 parts-fixtures/redraws 已提供 8 张样本；T6 未在工作区找到。拿 redraw-p02v2 代替会重复已有样本，减少独立真实案例，建议恢复 T6。 |
| test-vector-alpha-native.mjs | ① 保留：现役结构化重绘的透明孔洞、白色实体与源像素不变合同。 | work/build-cache/vector-samples/duck-2880.png；转矢量测试/画板 1.png、画板 2.png、画板 3.png。 原图未找到；test-vector-alpha.mjs 自产白色/透明合成图仍在。现有海报/展板图不能替代原图的透明孔洞、白色边缘和多尺度覆盖。 |
| test-vector-structured-automatic.mjs | ① 保留：现役自动部件与几何路径，不带人工校对的差异报告仍有价值。 | 转矢量测试/画板 1–3.png；work/vector-quality/p2/out/<画板>/plan.json、metrics.json、layered.svg；eval/out/<画板>/gsam-{1,2,3}.json 及对应 mask_png。 原图和同尺寸分割投票/参考计划缺失；real-20261106 原图已有，但没有配套语义标注，直接替换不能保持检查强度。 |
| test-vector-structured-joints.mjs | ① 保留：联结拟合、非联结几何不变与核心漏黑/多黑、MAE 门仍对应现役几何功能。 | 同 parity 的原图和 P2c 掩码/参考数据；还需脚本内旧实现替换点能匹配当前 occlusion.ts。 先看本轮失败位置；恢复完整夹具后核对旧实现对照，不能只删掉 assert.notEqual 或质量门。 |
| test-vector-structured-manual.mjs | ① 保留：手动控制点、G1/Alt、删点、撤销、持久化与缓存重建仍在；前半已有合成曲线单元断言。 | 转矢量测试/画板 1.png 与 parity 的配套分割数据。 真实部分硬断言“手（右）”等部件及共用几何；海报素材不含相同标注，替换会丢真实部件/持久化链路覆盖。 |
| test-vector-structured-parity.mjs | ① 保留：现役结构化产物集合/z序、鞋带、单侧误差与历史质量不回退门。 | 画板 1–3.png、work/vector-quality/p2 和 eval 数据；docs/qa/vector-structured-i3b/baseline.json；docs/qa/svg-structure-20261103/semantic-baseline.json；docs/qa/structured-speed-20261103/semantic-baseline.json。 坐标、部件名与逐部件 SHA/质量基线绑定；不能用任意当前图重录基线代替。工作区内未找到完整原始证据包。 |
| test-vector-structured-refit.mjs | ① 保留：点数/平滑参数、部件局部重拟合与 replay/candidate 往返仍在。 | 转矢量测试/画板 1.png 与 parity 的掩码/分割。 脚本按“手（右）/鞋（左）/文字”选择部件；现有 PNG 没有同一标注，直接替换会降低或改变部件调节合同。 |
| test-vector-structured-simplify.mjs | ① 保留：真实阶梯外缘曲线/单侧限制、旧 V3 距离查询逐值一致和 73–76 档单调仍有价值。 | work/build-cache/vector-samples/duck-192.png。 scripts/fixtures/structured-simplify/geometry-v3.ts 已在；合成曲线可继续测，但现有海报不能等价替换触发过默认档回跳的小黄鸭。 |
| test-vector-svg-structure.mjs | ① 保留：对象边界、外轮廓/双眼分离、腮红无新增黑边、Alpha 不回退和持久化仍是产品合同。 | work/build-cache/vector-samples/duck-192.png；docs/qa/svg-structure-20261103/duck-192-cpu-before.png。 真实部分使用固定腮红区域和双眼独立对象；通用海报替换无法保留这些已知缺陷的覆盖。合成拓扑断言本身仍有用。 |
| test-vector-svg-audit.mjs | ① 保留：现役生产 auditSvg 的原生 DOM 安全、结构、命名及路径不变验证。 | docs/qa/svg-structure-20261103 下 duck-192/board-{1,2,3}-{cpu,mask}-after.svg 共 8 张，以及 semantic-board-{1,2,3}.svg 共 3 张。 当前目录仅 README；缺 11 份历史 SVG。可用 scripts/qa/svg-structure.mjs 在补齐原输入与掩码后恢复；不能将期望 11 改小，也不能仅以合成攻击样例替代正向兼容覆盖。 |
| test-run-task-coverage.mjs | ① 保留：全仓长任务登记、显式归属、异步入口审计、RUNNERS 闸门和编辑器重开映射仍在。 | scripts/run-task-coverage.json 已在；不属于缺图片夹具问题。 当前源码与旧静态清单有差异。后续逐项审计新增/删除入口、登记原因再更新 manifest；不能自动回填为“全过”。本轮保持脚本和 manifest 不变。 |

## 验收与前后实测

环境：`TEMP/TMP/TMPDIR=G:/Project/momo-wt/p13-dead/work/build-cache/p13-dead`，`MOMO_QA_PORT=1481`，`MOMO_QA_NODE_MODULES=C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules`（只读工具依赖）。新增缓存与输出在 G 盘当前工作区。测试共用 Vite helper 已配置 `watch.ignored=['**/work/**','**/docs/**','**/src-tauri/**']` 与受限预优化入口；不启动原生应用。

原集成驱动写死 `p13-integ` 输出路径及旧基线树；使用 [qa-path-adapter.txt](qa-path-adapter.txt) 所记录的 Node `registerHooks` 加载钩子，替换驱动的缓存/证据目录、`baseline` 为题给树，并衔接以下实际产物路径；未改磁盘脚本、测试选择、断言、超时或失败退出码。驱动为内存对照额外跑一次指定树的 core-perf before，两轮复用同一记录。旧叶子脚本若另有固定产物路径，仍位于本工作区 G 盘 work/build-cache，不读取外部项目。

首次完整基线 151 项为 132 过/19 失败，其中三项是隔离路径衔接问题：并行浏览器读不到本任务正式 dist；文字质量用例读不到本轮取色 JSON；结构优化 UI 读不到本轮 compact JSON。仍在删除前，用相同源码、脚本 SHA256、断言和时限，将 `MOMO_QA_DIST` 指向任务要求的 `p13-dead/dist`；向 UI 传递现有 `MOMO_QA_REAL_CACHE` 为真实优化用例产物目录；向文字质量用例传递其生产者的 `MOMO_QA_EVIDENCE`。只重跑这三项，均退出 0。其余 148 项未消费这些变更，复用本轮实际日志；用于删除对照的基线为 135 过/16 失败。删除后完整 151 项使用同一校正配置。原始 132/19 与三次复验均保留，见 `integ-before-original-paths.json`、`integ-before-paths-verified.json` 以及 `integ-before.json.pathCorrections`。

| 命令 | 删除前退出码 | 删除后退出码 |
| --- | --- | --- |
| node_modules/.bin/tsc.cmd --noEmit | 0 | 0 |
| npm run build -- --configLoader runner --outDir work/build-cache/p13-dead/dist | 0 | 0 |
| node --import ./work/build-cache/p13-dead/run-paths.mjs scripts/run-p13-integ.mjs | 1 | 1 |

构建的 >500kB chunk 提示是既有警告，不是构建失败；本轮不进行拆包或重构。集成结果保留全部失败；同批脚本通过/失败相同才算删除未引入回归，不把夹具缺失或限时当作通过。

| 基线失败脚本 | 删除前 | 删除后 |
| --- | --- | --- |
| test-parts-clean.mjs | 1 | 1 |
| test-parts-font-files.mjs | 1 | 1 |
| test-parts-mask.mjs | 1 | 1 |
| test-parts-pdf-font-fallback.mjs | 1 | 1 |
| test-run-task-coverage.mjs | 1 | 1 |
| test-vector-alpha-native.mjs | 1 | 1 |
| test-vector-continuous-gradient-real.mjs | 1 | 1 |
| test-vector-reference-redraw-budget.mjs | 1 | 0 |
| test-vector-structured-automatic.mjs | 1 | 1 |
| test-vector-structured-joints.mjs | 1 | 1 |
| test-vector-structured-manual.mjs | 1 | 1 |
| test-vector-structured-parity.mjs | 1 | 1 |
| test-vector-structured-refit.mjs | 1 | 1 |
| test-vector-structured-simplify.mjs | 1 | 1 |
| test-vector-svg-audit.mjs | 1 | 1 |
| test-vector-svg-structure.mjs | 1 | 1 |

逐项比较：1 项差异，见 summary.json。 删除前 135 过/16 失败；删除后 136 过/15 失败。新增失败 0 项；删除后仍退出 1 的 15 项就是上表“删除后”列为 1 的脚本。测试脚本 SHA256 全部相同。

### 严格逐项一致的计时例外

`test-vector-reference-redraw-budget.mjs` 在全量基线退出 1、删除后退出 0。脚本只转译 `src/core/vectorRebuild/referenceRedraw.ts`，本轮没有修改该文件；从指定树提取的基线与当前源码转译后 SHA256 均为 `b58e35cd03e0967697a4818ca8c6ced011950b6d9965ebd8eaf95b10df04f90c`。基线取消实测 99.2879ms，删除后 103.7504ms，原断言要求 `100 <= abortDeliveredAtMs < 1000`；两轮均实际收到 AbortError，基线仅因 100ms 下界失败。

使用原脚本、原断言和原时限，固定三轮前后配对复验，六次均退出 0。没有循环重试到通过，也没有改写/覆盖全量退出码。详见 [budget-timing.json](budget-timing.json)。因此不能声称原全量矩阵逐项完全相同；这项计时差异原样报告，所测可执行代码相同且没有新增失败。

统计口径：`src` 全部常规文本文件（TS/TSX/CSS/MD），行数计实际行（末尾换行不另算空行）；dist 为全部文件原始字节，JS 为 .js 后缀总和。

| 指标 | 删除前 | 删除后 | 差值 |
| --- | --- | --- | --- |
| src 文件数 | 815 | 812 | -3 |
| src 行数 | 153600 | 152470 | -1130 |
| src 字节 | 10563789 | 10512084 | -51705 |
| dist 总字节 | 9674722 | 9674250 | -472 |
| dist JS 字节 | 7945177 | 7944705 | -472 |

最大 JS chunk（按删除前大小，输出名字含内容 hash）：

| 删除前 chunk | 字节 | 删除后 chunk/字节 |
| --- | --- | --- |
| assets/index-Ce6nzjR9.js | 3607676 | assets/index-D9-23IwQ.js / 3607292 |
| assets/vendor-three-BsGLKhjB.js | 728646 | assets/vendor-three-BsGLKhjB.js / 728646 |
| assets/pdf-DMRcuM1e.js | 434003 | assets/pdf-DMRcuM1e.js / 434003 |
| assets/pdf-C2OaWvfj.js | 429077 | assets/pdf-0P9sQ9Zf.js / 429077 |
| assets/vendor-psd-BylU6lua.js | 295116 | assets/vendor-psd-BylU6lua.js / 295116 |
| assets/vendor-react-Bd0UoxxC.js | 278903 | assets/vendor-react-Bd0UoxxC.js / 278903 |
| assets/structuredWorker-D39w3AeQ.js | 213810 | assets/structuredWorker-D39w3AeQ.js / 213810 |

JS 总大小变化 -472 字节；具体 chunk/hash 对照见 before-dist.json / after-dist.json，不据此声称性能提升。

完整运行日志保存在 `work/build-cache/p13-dead`/，不复制大型运行产物、dist、PSD 到证据目录。可核查的精简结果见 [summary.json](summary.json)、[deletions.json](deletions.json)、[integ-before.json](integ-before.json)、[integ-after.json](integ-after.json)、[scope-verification.json](scope-verification.json)。
