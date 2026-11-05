# T5：智能矢量并入矢量重建（2026-11-02）

本轮在主仓直接修改，未委派、未提交/推送、未建分支/worktree，未启动或重启 MOMO 桌面软件。浏览器使用已有 `http://[::1]:1430`，没有关闭该服务。所有任务临时文件、构建和证据位于 G 盘。

## 结论与复现

最终普通模式为 **结构化重绘、快速转矢量、高保真描摹、智能矢量（VTracer 可调）**。基础描摹不再单列；不把改名说成质量提升，不改 cutout 默认，不把 high-fidelity 当作始终更好的档位。原有专业参考校准路线保持原样。页脚按钮与通用导出菜单整合留给 T6。

合并前旧节点的预设/参数/导出集中在 `EditPanels.tsx`，运行集中在 `runner.ts::runVectorize`；矢量重建的 `vtracer-baseline` 却仅提交 Rust 固定参数。两者数据与运行状态不同，直接删旧 NodeKind 会破坏旧画布。旧菜单还把矢量重建放在“更多工具”里。改前相关源码快照位于 `work/build-cache/vector-merge/before/`，本次相对该快照的差异见 [task-snapshot.diff](task-snapshot.diff)，不是把主仓其他未提交改动算成本轮改动。

先扩展 T4 兼容断言，得到 **29 通过 / 1 失败**：实际 `vtracer-baseline`，预期 `smart-vector`，见 [red-core.log](red-core.log)。实现后同一断言及扩展检查为 **30/30**，见 [core-verified.log](core-verified.log)。

## 旧节点完整盘点

|位置|核实结果与处理|
|---|---|
|`src/core/types.ts::VectorizeData`、`NodeKind`|保留旧结构，未批量改写旧节点。承接 auto/poster/comic/bw/photo/line-art/flat、flatColors、mm/倍率、色彩模式、stacked/cutout、颜色精度、碎片过滤、路径精度、几何图元、fast/balanced/high-fidelity/few-nodes，以及 result/svg/W/H/pathCount/productionReady/qualityScore/report/reportDetail。|
|`src/core/runner.ts::runVectorize` / `RUNNERS` / selfSig / hasFreshOutput|旧运行注册、上游顺序、脏标记和 runFlow/runAllFlows 调度保留。原预设自动分析、enhanceLocal analysisMap/保结构 guide、候选评分及报告抽到 `vectorRebuild/smartNative.ts` 共用。|
|`nodes/VectorizeNode.tsx` / `EditPanels.tsx`|旧显示、运行、SVG/PDF/AI/CDR/EPS/PNG 导出与收入资产库保留；增加“在矢量重建中打开”。参数控件和导出协议抽成共享模块。|
|`nodeCatalog.tsx` / `SmartCanvas.tsx`|目录项删除，因此工具坞、快速添加和目录驱动快捷键不再新建旧节点；删除图片右键“智能矢量”。`vectorize: VectorizeNode` 注册保留。|
|`boardStore.ts`|defaultData、NODE_INPUTS、尺寸、标签和旧数据加载保留；addNode/spawnEdit 拒绝新建旧计算节点。**核实实际旧行为：outPortType(vectorize) 为 null、节点只有 PortIn，SVG 是终端导出产物，并非可直接喂超分的位图输出**。没有擅自把旧 SVG 变成下游位图口。原有依赖边仍可读取和参与拓扑调度。|
|`types.ts` / `settingsStore.normalize()` / `HotkeysTab.tsx`|保留废弃 HotkeyAction 键名以兼容旧设置；默认 addVectorize 为空，加载/导入的历史自定义绑定归一化为空；从设置动作分组移除。|
|`nodePreview.ts` / `localMcp/tasks.ts`|旧 SVG 预览、历史产物读取保留。MCP 新建白名单本来只有 prompt/note/imageGen/videoGen/comfy，不含 vectorize。|
|`agentRuntime/plan.ts`、能力注册、内置 Skill/模板|Agent 计划类型和现有新建能力没有 vectorize，不新增该能力。扫描 src/skills/public 未发现额外内置 vectorize 模板入口；旧工程/模板包含的历史数据仍可导入。模板回归继续验证候选与媒体引用。|
|`PlanarSheetPanel.tsx`|“清理色块并转 SVG”改为打开当前平面稿的智能矢量草稿，保留其 flat/12色/high-fidelity/碎片1偏好，不再暗中新建并运行 vectorize 节点；用户在统一面板审阅后运行。|
|资产分类|`AssetKind=vector`、SVG 文件识别、缩略图、资产库分类和预览均保留；新结果仍以 SVG 收入原“矢量”分类。|

## 实现与兼容方式

- `smartConfig.ts` 保留旧默认 auto/auto/stacked、0/0/2、geometry=false、balanced；共享参数控件显示全部七类预设和四档评分策略。模式不使用的保护/锁色/文字配置只保留，不提交；通用输出背景继续使用原控件。下拉使用带图标的 PopSelect，运行期间禁用参数和迟到的参数回调。
- `smartNative.ts` / `smartExport.ts` 由旧节点与新模式共同调用；新模式继续走原 `vectorize_image` / `vectorize_cancel`，不新建第二套 Rust 描摹引擎。新候选进入原有 CAS、进度、取消、错误、资源落库与迟到守卫，保存旧评分报告；SVG 经审计后生成真实 PNG 预览和 SHA。VTracer 没有共边权威文档，不伪造可选路径/共享锚点或保护能力。
- `legacy.ts` 将旧节点的首张上游图片与参数复制到**新增的 image 草稿容器**。旧节点的数据、选择、参数、全部连线、SVG 历史结果和资产引用均不修改。新增草稿通过现有 insertFragment 单事务进入撤销；一步撤销移除新增草稿，重做恢复。新容器是独立图片，不增加会在旧工程清洗中被删除的伪输入连线。源图改变/切板/旧节点运行时拒绝迁移。
- 候选继续使用 T2 的“输出为新节点 / 可选应用为新版本”，原图保留；更换模式不自动运行，不替换历史候选。旧节点历史 SVG 留在旧节点，仍可直接导出，不把它伪装成重新生成且已校验的新候选。
- `draft.ts` 读取 `config.engine === 'vtracer-baseline'` 时映射为 `smart-vector`，冻结原 Rust 固定值：**poster / color / stacked / balanced / colorPrecision=0 / filterSpeckle=0 / pathPrecision=2 / geometry=false**。核对源为 `src-tauri/src/vector_rebuild.rs:497` 起的 base_cfg；flat_colors=None，仅在 flat 预设使用的色数不参与旧 poster 输出。`smartBaseline` 标记阻止旧固定路线突然消费 enhanceLocal 分析/guide。历史候选引擎标记、SVG、预览资源、所选候选、operationRevision、参考/保护记录、背景偏好保持不变。编辑 VTracer 参数后解除固定路线标记。
- 入口现在位于图片“编辑 → 创作”，紧跟“创意模板”。有效图自动带入；图片尚未解码/损坏时禁用并给出 title，空图片及视频不显示该入口。源码入口提示已同步；设置“部件识别”页并无旧位置文案，故未改。历史 QA/验收档案保留其当时记录，不回写成新入口。

完整本轮文件清单见 [changed-files.json](changed-files.json)。未修改本任务允许范围外的产品源文件。

## 验证与命令

统一设置 `TEMP/TMP/TMPDIR=G:/Project/momo智能画布/work/build-cache/tmp`。未运行 Cargo；现有 `.cargo/config.toml` 的 target-dir 本就位于 G 盘。

|命令|结果与证据|
|---|---|
|`npx tsc --noEmit`|退出0，0错误；[tsc-final.log](tsc-final.log)。保留 npm 的 store-dir 环境警告。|
|`pnpm build`|退出0，`✓ built`；[build-final.log](build-final.log)。有既有大 chunk / 动静态混合 import 警告，无构建错误。|
|`node scripts/test-vector-rebuild-core.mjs`|30/30；[core-verified.log](core-verified.log)。|
|`node scripts/test-vector-rebuild-lifecycle.mjs`|50项通过；[lifecycle-final.log](lifecycle-final.log)。|
|`node scripts/test-vector-rebuild-export-choice.mjs`|6/6；[export-choice-final.log](export-choice-final.log)。|
|`node scripts/test-vector-rebuild-media.mjs`|16项通过；[media-final.log](media-final.log)。|
|`node scripts/test-vector-rebuild-template.mjs`|6/6；[template-final.log](template-final.log)。|
|`node scripts/test-vector-rebuild-svg.mjs`|52项通过；[svg-final.log](svg-final.log)。|
|`node scripts/test-vector-rebuild-dpi.mjs`|36组布局通过；[dpi-final.log](dpi-final.log)。|
|`node scripts/test-vector-rebuild-ui.mjs`|静态合同与真实 DOM 行为全部通过；[ui-static-final.log](ui-static-final.log)。旧固定预设断言按新智能模式更新，仍检查无效容差隐藏与约束诚实提示。|
|`node scripts/test-vector-rebuild-ui-actions.mjs`|36/36；[ui-actions-final.log](ui-actions-final.log)。新增智能参数运行冻结检查；原约束保留、错误恢复、取消等断言保留。|
|`node scripts/qa/vector-merge.mjs`|11组真实浏览器检查；[browser-results.json](browser-results.json)。真实 board init/flush、JSON重开、撤销/重做，包含旧SVG下载。[旧画布JSON](legacy-input.json)、[导出的旧SVG](legacy-export.svg)。|
|`node scripts/qa/vector-merge-protocol.mjs`|25项；[protocol-results.json](protocol-results.json)。真实 board/旧 runFlow/新 runner/导出/资产库/取消/换图/失败，磁盘与IPC隔离。SVG响应为固定协议样本，不声称本轮真实引擎出图。|
|`node scripts/qa/vector-merge-audit.mjs`|9项；[audit-results.json](audit-results.json)。运行时配置与T4 after-runtime 完全一致，实际 inkvec.exe 和补丁来源清单 SHA 与T4相同；07-* 及原补丁哈希留档。|

本机 PATH 起初没有 pnpm；发现运行时自带 pnpm 11.25.0 后，首次执行试图自动 install，并因非TTY拒绝清空旧依赖目录，见 [build.log](build.log)。**没有强制清空或安装依赖**。最终仅为本次进程设置 `pnpm_config_verify_deps_before_run=warn`，将已有运行时 fallback 目录加入本次 PATH，再执行原 `pnpm build`。账户、全局配置、包管理器与锁文件均未修改。

菜单截图为 1024/1280/1440 窗口等效宽度，各测 100%/125%（CSS视口按显示缩放折算）；每组记录实际 viewport、位置、双列宽度与scroll宽度。见 [1024/125%](menu-1024-1.25.png)、[1280/100%](menu-1280-1.png)、[1440/100%](menu-1440-1.png)、[智能参数](smart-controls.png)。均等待入场动画完成后截图。

## 未验证与能力边界

- **未验证：原生 MOMO GUI、桌面进程关闭重启、真实 Tauri IPC 全链、Illustrator/CorelDRAW 应用启动及 AI/CDR 文件回开。** 本轮不启动桌面软件，留给最终统一桌面验收；不能把浏览器/隔离协议或构建成功写成这些项目通过。
- **未验证：本轮重新执行真实 VTracer/Inkvec 图像矩阵、真实 AI/CDR/PDF 文件生成。** 引擎与 T4 资源未改，T4 的15/15字节相同结论作为路线依据；本轮验证参数、SVG审计、实际浏览器渲染、转换请求尺寸和保存协议，不冒称重新获得模型/引擎质量证明。
- VTracer 仍有 T4 记录的细线、连续/弱 Alpha 和 RGB色键限制。保留透明输出偏好、透明边与白色主体的协议样例通过，不表示所有图的 Alpha 或商业质量已合格。旧 productionReady/评分仅作旧门槛报告；新模式不提升为严格 PASS。
- 跨完整进程重启的撤销栈本来不持久化，本轮未改变它。迁移/输出在当前会话可一步撤销重做；保存重开后数据恢复，再次输出仍可正常撤销重做。旧节点永久保留，回滚不依赖持久化撤销栈。
