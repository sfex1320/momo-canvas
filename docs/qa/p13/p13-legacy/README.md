# P13-W23 旧代码与专属测试清理

核心清理已落盘；删除后完整回归尚未结束，不作最终通过声明。

基线 `ebc74ea`；工作区 `G:/Project/momo-wt/p13-legacy`；QA 端口 `1505`。由 Codex 本人执行，无子智能体或外部执行服务，不提交、不推送。没有读取其他工作区的项目文件或 AppData，没有启动/重启/强杀 MOMO、安装依赖或发起真实付费模型请求。

## 执行范围

- [x] 按 W13 README 与 decisions.json 核对 B 类 29 个、C 类 2 个。
- [x] 保存删除前 AST 可达图、文件摘要与行数；预检混合测试及矢量入口。
- [x] 完整运行删除前集成。
- [x] 删除 31 个旧模块、strokeMeasure 专属单测、5 个专属脚本及导入工具；调整 28 个测试/页面/清单。
- [x] 重新扫描与内容/换行/清单审查，保留所有仍在生产使用的文件。
- [ ] 完整运行删除后集成并逐项对照。

只做删除与测试入口调整。`src/core/types.ts`、Legacy/持久化字段、兼容空钩子、其余保留源码及 `public/licenses/` 均保持原样；没有产品代码重构或行为修改。测试文件沿用各自原有 LF/CRLF。

## 删除源文件

已删除 32 个 src 文件，共 2709 行；其中 29 个 B 类、2 个 C 类，另 1 个 strokeMeasure 专属单测。

| 文件 | 分类 | 删除行数 |
| --- | --- | ---: |
| src/core/agentRuntime/audioCurrentUse.ts | B | 19 |
| src/core/agentRuntime/goalContinuationWindowHost.ts | B | 34 |
| src/core/agentRuntime/goalNegativeImageReconcile.ts | B | 76 |
| src/core/agentRuntime/knownInvalidContentReviewHost.ts | B | 59 |
| src/core/agentRuntime/taskDispositionHost.ts | B | 56 |
| src/core/agentRuntime/workflowTemplates.ts | B | 73 |
| src/core/artboard.ts | B | 57 |
| src/core/cursorCatalog.ts | C | 73 |
| src/core/cutline.ts | B | 27 |
| src/core/pngDpi.ts | B | 43 |
| src/core/poster/repair.ts | B | 16 |
| src/core/vectorRebuild/strokeMeasure.test.ts | 专属单测 | 176 |
| src/core/vectorRebuild/strokeMeasure.ts | C | 509 |
| src/core/vectorRebuild/structured/index.ts | B | 19 |
| src/core/vectorRebuild/textMask.ts | B | 15 |
| src/modules/agent/AgentAssetReplacementControls.tsx | B | 60 |
| src/modules/agent/AgentDesignControls.tsx | B | 75 |
| src/modules/agent/AgentDirectorControls.tsx | B | 90 |
| src/modules/agent/AgentGroupInputControls.tsx | B | 58 |
| src/modules/agent/AgentImageSizeControls.tsx | B | 31 |
| src/modules/agent/AgentInputControls.tsx | B | 110 |
| src/modules/agent/AgentPlanningReceipts.tsx | B | 5 |
| src/modules/agent/AgentProjectCheckpointControls.tsx | B | 9 |
| src/modules/agent/AgentRunCheckpoint.tsx | B | 12 |
| src/modules/agent/AgentSeedControls.tsx | B | 25 |
| src/modules/agent/AgentSharedOutputControls.tsx | B | 45 |
| src/modules/agent/AgentStaticTextControls.tsx | B | 29 |
| src/modules/agent/AgentVideoDurationControls.tsx | B | 36 |
| src/modules/agent/AutonomousPanel.tsx | B | 246 |
| src/modules/canvas/DesignTools.tsx | B | 44 |
| src/modules/canvas/ProductionPanel.tsx | B | 43 |
| src/modules/studio/director/AIDirectorStation.tsx | B | 539 |

专属测试脚本：

- scripts/test-agent-audio-current-use.mjs
- scripts/test-agent-goal-continuation-window.mjs
- scripts/test-agent-known-invalid-content-review.mjs
- scripts/test-agent-director-controls.mjs
- scripts/test-vector-text-mask.mjs

它们分别只验证已退役的 audioCurrentUse、继续窗口宿主、无效内容审阅宿主、AgentDirectorControls 或 textMask 入口；关联的端口/规则只是这些宿主用例的支撑，不删除仍在生产使用的规则模块。

工具：`scripts/import-cursor-icons.py` 随旧 cursorCatalog 删除，历史许可文件保留。

## 逐个测试改动

| 文件 | 移除 | 保留 |
| --- | --- | --- |
| scripts/test-board-selectors.mjs | 旧共享输出控件的拖动作废、在途取消与卸载检查 | 全部签名、集合、引用稳定性和 SegmentWriter 拖动作废检查 |
| scripts/test-poster-processing.mjs | 旧 repair.ts 的 5 条蒙版断言及导入 | OCR 空间去重/文案、MING 归属/模板、海报校验与 fitTextWidth 全部断言 |
| scripts/test-agent-initial-manual-video.mjs | 来源摘要中的旧 UI 文件 | 全部生产事务、冷恢复、CAS、拒绝路径与媒体检查断言 |
| scripts/test-cursor-theme.mjs | 目录导入、旧图标 source/body/提交绑定检查 | 408 个现役资源的所有断言、Tabler/Phosphor MIT 与 Lucide ISC 许可检查 |
| scripts/qa/audit.ts | PNG DPI 写入的像素/物理块用例 | 其他审计用例原文保留（含单位换算） |
| scripts/qa/deep.tsx | 刀线外框/孔洞/毫米/噪点上限用例 | GLB 骨骼、录音、语音、画布与 ComfyUI 等其余用例 |
| scripts/qa/extraAudit.ts | 画板尺寸、出血、PNG 与撤销用例 | 品牌、制图、ComfyUI、取消/幂等、关键帧、视频/局部修订全部用例 |
| scripts/qa/finishVisual.tsx | 旧设计工具按钮、状态与挂载 | 3D/画布/制图预览与主题切换 |
| scripts/test-canvas-drag-perf-runtime.mjs | 7 个旧控件的 import、挂载和专属计数目标 | 60 节点/120 帧、现役组件挂载/重渲染、剪刀次数、引用更新与组排序等全部断言；输出可重定向 |
| scripts/test-canvas-subscription-regressions.mjs | 回归发现/基线组件正则中的旧控件名 | 现役组件、功能与测试名匹配规则 |
| scripts/qa/canvas-subscription-worktree.mjs | 回归发现/基线组件正则中的旧控件名 | 现役组件、功能与测试名匹配规则 |
| scripts/qa/director-d1.tsx | 旧 Agent 六组控件、AutonomousPanel 模式及其专属 busy/act | 导演台素材/分段、视频参数、GGUF、Skill 变量及检查点写失败夹具（保留切模式重置 run） |
| scripts/qa/director-d1.mjs | 旧助手六区域、busy 与流程模板用例/截图 | 素材层级命中、资料版本/资产、分段四类资料、视频参数、GGUF、Skill、写失败与全部通用菜单断言；端口/输出沿用任务环境 |
| scripts/qa/director-d1-regressions.mjs | 已删 AgentDirectorControls 专属脚本项 | 其余串行回归登记 |
| scripts/test-agent-task-disposition.mjs | taskDispositionHost 的 Store/所有权/恢复/完成集成用例及其依赖后像 | 纯 taskDisposition proof、grant 篡改、冻结任务、上下游/分组/跨板保护与原夹具不变断言；固定根改本工作区 |
| scripts/test-negative-image-reconcile.mjs | 旧 reconcile API 的 proof/幂等/拒绝/后像和后续宿主集成用例 | 真实原文目标推导不得将否定句推为正向 image、冻结行不变断言 |
| scripts/test-agent-current-output-selection.mjs | 旧产物替换控件的 hooks/JSX、picked/订阅/授权/恢复用例和 agentOutputSlotFor 抽取 | 原 assetUrl 非空断言、真实 isTauri/assetUrl 源抽取及源码摘要；隔离 convertFileSrc 不变 |
| scripts/vector-structured-test-utils.mjs | 旧 structured/index 构建入口 | 全部原有用例、阈值及固定 Git 基线 |
| scripts/vector-structured-gradient-utils.mjs | 旧 structured/index 构建入口 | 全部原有用例、阈值及固定 Git 基线 |
| scripts/test-vector-structured-joints.mjs | 旧 structured/index 构建入口 | 全部原有用例、阈值及固定 Git 基线 |
| scripts/test-vector-structured-gradient-real.mjs | 旧 structured/index 构建入口 | 全部原有用例、阈值及固定 Git 基线 |
| scripts/test-vector-parts-vision.mjs | 旧 structured/index 聚合路径 | 全部原有用例、阈值及固定 Git 基线 |
| scripts/test-vector-auto-hue.mjs | 旧 structured/index 聚合路径 | 全部原有用例、阈值及固定 Git 基线 |
| scripts/qa/svg-structure.mjs | 旧 structured/index 聚合路径 | 全部原有用例、阈值及固定 Git 基线 |
| scripts/qa/structured-simplify-utils.mjs | 旧 structured/index 聚合路径 | 全部原有用例、阈值及固定 Git 基线 |
| scripts/qa/structured-simplify-probe.mjs | 旧 structured/index 聚合路径 | 全部原有用例、阈值及固定 Git 基线 |
| scripts/vector-continuous-gradient-utils.mjs | 旧 structured/index 聚合路径 | 全部原有用例、阈值及固定 Git 基线 |
| scripts/run-task-coverage.json | 仅属于已删源文件的登记条目 | reviewed、其余登记与原排列/换行不变 |

`test-agent-current-output-selection.mjs` 原用例均围绕旧控件；仅独立的 assetUrl 非空断言继续执行，保留真实源函数抽取、相同 convertFileSrc 桩和源码摘要，不以此冒充原 UI 覆盖。`test-agent-task-disposition.mjs` 保留原纯规则段；`test-negative-image-reconcile.mjs` 保留原目标推导段；其余依赖已删宿主产出的 proof/后像的集成用例随宿主退役。

矢量入口在测试内改为直接从 pipeline/raster/core/metrics/render/gradientRegions/gradientPaint 等具体模块导入；公共 loadCore 保留原 92 个运行时导出。固定历史 Git 基线、样本、阈值与断言原文不变，未另建替代的产品聚合入口。

run-task-coverage.json 仅逐行删除属于本轮源文件的 41 条登记，其他 key/value、reviewed 字段、排列及换行原样保留。run-p13-integ.mjs 通过 readdir 自动发现叶子脚本，没有手写 text-mask 项；删除脚本即从运行计划退出。另从 director-d1 串行清单移除旧控件脚本，从订阅回归的匹配正则移除旧控件名。

保留的历史文本引用：`scripts/qa/cursor-preview.mjs` 从固定 Git 提交 `f0140e0830ad1b8b76d88531cffedf2d156902d2` 读取旧目录做改版前盘点，不读取当前已删文件；`tsconfig.json` 中的旧测试 exclude 与许可/历史文档文字按白名单保持原样。`test-agent-conversation-ui.mjs` 对不渲染 AutonomousPanel 的负向断言保留，未依赖该模块。

## 可达性与源码统计

扫描器 `work/build-cache/p13-legacy/dead-scan.cjs` 从 src/main.tsx 出发，覆盖静态 import/export、类型 import、字面动态 import、new URL/Worker 路径，剥离查询后缀并解析文件/目录 index；不跟随 node_modules junction。另核查 import.meta.glob 与动态路径。

| 指标 | 删除前 | 删除后 | 变化 |
| --- | ---: | ---: | ---: |
| src 全部文件 | 812 | 780 | -32 |
| src 全部行数 | 152638 | 149929 | -2709 |
| TS/TSX 等源文件 | 785 | 753 | -32 |
| TS/TSX 等源码行数 | 134295 | 131586 | -2709 |
| 生产可达文件 | 737 | 737 | 0 |
| 非测试不可达文件（含声明） | 32 | 1 | -31 |

删除后剩余 780 个 src 文件逐文件 SHA256 与删除前一致，生产可达仍为 737 个。没有露出仅由已删模块使用的新孤立源文件。唯一非测试不可达文件为 src/vite-env.d.ts，它提供 TypeScript 环境声明，保留；其余不可达是既有的 15 个源内测试，未扩大清理范围。

保留的源内测试（均非本次新出现的不可达文件）：

- src/core/comfySync/comfySync.test.ts
- src/core/directorIsolation.test.ts
- src/core/interactionRegression.test.ts
- src/core/scriptIngest.test.ts
- src/core/services/comfyVideoSpec.test.ts
- src/core/services/mcpClient.test.ts
- src/core/services/videoGenBodies.test.ts
- src/core/studio/h3Bilingual.test.ts
- src/core/studio/projectAssetRouter.test.ts
- src/core/studio/projectWorkspace.test.ts
- src/core/studio/specCapability.test.ts
- src/core/studio/videoSpec.test.ts
- src/core/vectorRebuild/projectiveRefine.test.ts
- src/core/vectorRebuild/projectiveSilhouette.test.ts
- src/core/vectorRebuild/receiptTolerance.test.ts

## 完整回归对照

执行 `node scripts/run-p13-integ.mjs`，两边均包含 `tsc --noEmit` 与 `npm run build -- --configLoader runner --outDir work/build-cache/p13-legacy/dist`。临时目录、npm/Vite 缓存与所有输出均在本工作区 G 盘任务目录；MOMO_QA_NODE_MODULES 使用用户指定的只读依赖目录。保持驱动原有历史基线与失败分类，没有放宽断言、门限或补造夹具。

| 阶段 | 总退出码 | 完成/总项（含 tsc/build） | 通过 | 预期失败 | 未登记失败 | 未执行 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 删除前 | 1 | 164/164 | 145 | 13 | 1 | 5 |
| 删除后 | 运行中 | 85/163 | 77 | 5 | 0 | 3 |

待两边完整运行结束后计算新增失败；不得把当前中间状态当最终验收。


真实连续渐变矩阵：删除前 14/20 通过、6/20 预期失败；删除后 14/20 通过、6/20 预期失败。既有失败组：newyear/auto（falseEdges）、newyear/4（falseEdges）、arch/auto（buildings/falseEdges）、arch/2（buildings/falseEdges）、arch/4（buildings/falseEdges）、arch/8（buildings/falseEdges）。

真实矢量历史夹具未随本工作区提供，按原断言保留失败；不访问主仓补样本。未启用真实 Rust/GPU/Python 分组，原生 PDF、GPU 与真实 OCR/LaMa 不计为通过。

## 专项与静态证据

| 专项脚本 | 删除前退出码 | 删除后退出码 |
| --- | ---: | ---: |
| scripts/test-board-selectors.mjs | 0 | 0 |
| scripts/test-poster-processing.mjs | 0 | 0 |
| scripts/test-cursor-theme.mjs | 0 | 0 |
| scripts/test-agent-current-output-selection.mjs | 0 | 0 |
| scripts/test-agent-initial-manual-video.mjs | 1 | 1 |
| scripts/test-agent-task-disposition.mjs | 1 | 1 |
| scripts/test-negative-image-reconcile.mjs | 1 | 1 |

浏览器专项：director-d1 和 canvas-drag 删除前后均退出 0。导演台素材/分段、视频参数、GGUF、Skill 与写失败共 6 项保留用例全部通过，页面错误 0；画布保留 60 节点 × 120 帧 × 4 场景，全部渲染/剪刀次数及交互硬断言通过。boardSelectors 为 32→27 项，仅移除旧 SharedOutput 控件的一轮 5 项检查；保留其余全部签名/订阅断言。

独立核对：101 个生产 dist 文件路径及 SHA256 与删除前完全相同；Node、项目配置与真实夹具摘要一致；Git 受跟踪改动 66 个文件，均在本任务白名单。

删除后的 15 次直接入口编译（含 5 个固定历史 Git 对照）均退出 0，构建输入没有任何已删文件。

画布专项首次删除后记录保留于 browser-after/canvas-drag。该次运行期间清理了 3 行无用空白，核对确认摘要只差这些空白，业务断言未变。待完整集成结束后单独补跑，以对齐最终脚本摘要。

画布实测 P95（4 场景，毫秒）：删除前 9.4 / 11.1 / 8.2 / 10.3；删除后 11.8 / 14.3 / 11.2 / 13.2。每条边最多剪刀计算均为 1 次，原硬门为 ≤2 次。16ms P95 沿用原脚本的实测目标，不新增或放宽门限，不宣称原生桌面性能验收。

专项的环境加载器只重定向固定主仓根、旧输出目录和 FFmpeg 工具路径，所有 IO 落在本工作区；不修改业务断言。FFmpeg 使用本机现有 C:/Users/96311/tools/ffmpeg/ffmpeg.exe，仅在 G 盘生成技术夹具。

已观察到的旧专项限制：人工视频脚本的桩缺 resolveModelCard/errMsg/toDataUrl/uid；负向图片脚本的桩缺 pingComfy/localAssetPath；任务封存缺历史 native 快照与授权夹具。保留原断言，不借机修复无关测试桩或读取其他工作区。

混合 QA 页源码依赖编译：deep、extraAudit、finishVisual、director-d1 删除前均为 0；audit.ts 两边预检均因既有 elementFlat 模块缺失退出 1。删除后四页编译仍为 0，audit.ts 同一缺失错误未变。这些仅是依赖编译，不宣称全部页面已做浏览器/原生 GUI 验收。

保留的素材页三主题截图（独立合成夹具，非用户存储）：[light](material-light.png)、[dark](material-dark.png)、[black](material-black.png)。

完整日志/产物：work/build-cache/p13-legacy/；本目录只保存 README、汇总 JSON 与少量三主题截图，不保存 dist、PSD 或整套运行产物。
