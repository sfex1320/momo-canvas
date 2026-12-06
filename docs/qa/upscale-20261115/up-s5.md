# up-s5 交付与合并验收

工作区：G:/Project/momo-wt/rust-1。基于已审查的 up-s1～up-s4 全部未提交改动继续；未提交、推送或启动用户应用。本轮未修改 Rust、SeedVR2 视频实现、共享权重、用户工作流或账户。所有构建/缓存/临时/证据在本工作区 G 盘。

## 结果

- 矢量背景：旧节点底部工具栏及现代重绘结果区均有「背景调整」。自动建议后需确认对象，支持图上点选/拖框和列表，纯色/线性/径向、颜色节点和方向可调。一个底层背景替换碎块，前景保留；原尺寸复检超差须确认。旧节点单步撤销，现代面板另存候选并恢复原稿。
- SeedVR2图片：唯一清单 retired:true；新建/选择、批量、Agent与MCP统一过滤，显式请求明确拒绝。旧节点、engine/selfSig、成品、报告与资产模型保留，重跑不执行，用户主动改选后再运行。关闭标记可恢复实现；视频完全保留。
- 合并收尾：实际AST清单2183异步入口、280标记/账本、41个beginTask，8类重开映射通过。paid快照仅enhanceLocal变化；既有derivedOutputFields中的skinTextureResult/backgroundRepair及通用SVG结果字段已齐，无额外顶层结果字段。AGENTS仅追加一条，已逐字节验证后文不变。

## 复用和实测

已有 DrawingSource、颜色数/渐变/叠放、prepareColorPalette、paletteMerge/regionMerge、continuousField 支持重新生成和过程校对；enhanceVector已有原尺回评，svgDraw已有sanitizeSvg。这些没有提供任意已有SVG的后置单背景替换，本轮补在现有结果面板中，复用backgroundFit，不新建拟合体系。详细调查见 core/README.md。

核心合成：16背景碎块→1；纯色#C72838误差0；干净渐变背景MAE **0.191428/255**，不透明前景0通道变化；前景11327覆盖像素超抗锯齿容差0，边缘最大3级。故意覆盖前景时225像素超差并触发确认。真实浏览器sanitizeSvg、严格auditSvg、唯一ID、非零viewBox/祖先变换、无源图3:1面积加权#BF0040及曲面近似均验。

UI三主题和390px窄窗截图：ui/evidence/vector-background-{light,dark,black,narrow,narrow-actions}.png；超差确认图vector-background-warning.png。SeedVR旧节点三主题/760px窄窗见seedvr/engines/evidence/seedvr-retired-*.png。主代理已查看图像；页面异常0。

## 逐文件改动

这里只列up-s5实际改动；开始时已有的VOSR、FaceUpDAT、位图/PSD背景与Rust改动保留。新增工作记录/日志/临时测试运行器位于本目录。

| 文件 | 本次改变/必要原因 |
| --- | --- |
| `src/core/vectorBackground.ts` | 复用backgroundFit/structured色差/sanitizeSvg，分析对象、稳健纯色/渐变、唯一ID、原尺寸前景复检、曲面近似与明确边界。 |
| `src/core/vectorBackgroundCandidate.ts` | 背景后处理另存独立候选；严格审计、PNG原尺回渲和SHA，不继承旧几何或评分。 |
| `src/core/vectorRebuild/draft.ts` | 回读并校验svg-background候选；不将后处理混为新的描摹引擎。 |
| `src/core/types.ts` | 单一清单为seedvr增加retired标记/集中门；扩展背景候选类型。保留VOSR、皮肤与位图背景已有类型。 |
| `src/modules/canvas/VectorBackgroundControls.tsx` | 对象点选/拖框/列表确认、颜色节点/方向、灰字说明、前后预览、超差确认、取消/版本守卫和任务归属。 |
| `src/modules/canvas/vectorBackground.css` | 仅作用于背景控件的主题令牌、滚动与窄窗布局。 |
| `src/modules/canvas/VectorBackgroundLegacy.tsx` | 旧矢量结果同步守卫后可撤销写回；原参数/selfSig和旧资产保留。 |
| `src/modules/canvas/VectorRebuildPanel.tsx` | 结果区背景入口、独立候选保存/恢复、沿原CAS保存与应用/导出；保留原候选。 |
| `src/modules/canvas/EditPanels.tsx` | 背景调整入口；图片增强新方式过滤退役项，旧SeedVR参数只读且主动改选后才能运行。 |
| `src/modules/canvas/nodes/EnhanceLocalNode.tsx` | 旧SeedVR节点显示已下架，历史结果/报告/标签仍沿原显示。 |
| `src/core/runner.ts` | 仅新增图片退役方式重跑门；不改旧selfSig。保留此前VOSR和皮肤结果。 |
| `src/core/enhanceBatch.ts` | 创建批量节点前明确拒绝退役图片方式。 |
| `src/core/agentRuntime/derivedCapabilities/enhanceLocal.ts` | 新规划/执行拒绝seedvr、历史校验允许；目录/用途由现行引擎清单生成。 |
| `src/core/agentRuntime/derivedCapabilities/legacy.ts` | 助手引擎字段统一过滤retired；保留视频能力的seedvr枚举。 |
| `src/core/localMcp/processing.ts` | 免费引擎清单过滤与明确中文拒绝；保留视频分支。 |
| `src/core/localMcp/runtime.ts` | 实际可选图片方式说明跟随唯一清单。 |
| `src/core/localMcp/tools.ts` | 图片提示改为当前可用方式；视频准备说明不改。 |
| `src/core/agentRuntime/capabilityCoverage.ts` | 明确背景位图/矢量暂未接Agent的人工确认边界。 |
| `scripts/fixtures/agent-paid-descriptors.json` | 按最终目录/schema统一快照；本次只变化enhanceLocal的context/descriptors/schema。 |
| `scripts/run-task-coverage.json` | 按真实AST更新；逐项审计新增FaceUpDAT和矢量背景入口，保留所有既有模块归属。 |
| `scripts/test-vector-background.mjs` | 红色渐变碎块/源位图、纯色误差、前景像素、近似、ID、安全门和边界。 |
| `scripts/test-vector-background-candidate.mjs` | 独立候选回读、原稿恢复、拒绝过期结构与虚假PASS。 |
| `scripts/test-vector-background-ui.mjs` | 真实既有面板/画布store、点选/拖框、参数失效、保存/撤销/恢复、超差确认、三主题与390px。 |
| `scripts/qa/vector-background-core.html` | 核心浏览器验收入口。 |
| `scripts/qa/vector-background-ui.html` | 面板浏览器验收入口。 |
| `scripts/qa/vector-background-ui.tsx` | 合成矢量海报、源PNG与真实节点/草稿隔离宿主。 |
| `scripts/test-enhance-engines.mjs` | 下架入口、历史只读与重跑门；仅隔离页关闭标记复验原实现。 |
| `scripts/test-enhance-seedvr.mjs` | 可逆退役元数据及保留图片实现回归。 |
| `scripts/test-enhance-batch.mjs` | 批量明确拒绝seedvr，沿最终方式清单。 |
| `scripts/test-enhance-batch-ui.mjs` | 批量菜单不再列SeedVR，VOSR选项和真实界面回归。 |
| `scripts/test-local-mcp-processing.mjs` | MCP明确退役错误，现行免费方式成功与视频兼容。 |
| `scripts/test-agent-derived-registry.mjs` | 现行引擎与历史例外断言，完整目录快照验证。 |
| `scripts/test-agent-derived-goalrun-enhance.mjs` | 历史SeedVR读取/当前拒绝及现行放大交付。 |
| `scripts/test-agent-planreq-coverage.mjs` | 当前任务拒绝下架方式，VOSR与历史计划兼容。 |
| `docs/使用说明/背景修复.md` | 增加矢量结果入口、编辑步骤、复检/恢复和实际限制。 |
| `docs/使用说明/MOMO超清增强-使用说明.md` | 增加图片SeedVR下架、旧画布行为及VOSR/local替代。 |
| `AGENTS.md` | 只在顶部追加一条2026-11-15超分升级记录，后文原始字节不变。 |

## 相关验证总表

33条最终命令通过；1条历史夹具环境阻塞，未解决的新失败0。不是整套回归。服务、ComfyUI、原生命令边界均为替身；SVG和位图背景界面使用真实Chromium/Worker/画布store。主代理独立运行了类型、VOSR/皮肤、视频、MCP、共享目录、位图背景、矢量面板等关键验收；B的12条证据经命令、日志和全部受测SHA核对后一致复用，未机械重复。

需要Canvas的测试使用用户指定的MOMO_QA_NODE_MODULES；最终验收QA端口1580–1599；开发时一次旧模型测试继承默认1820，已改为1583重新执行，最终证据以1583为准。TEMP/TMP/TMPDIR显式指向本任务G盘；个别现有测试内部再设为其G盘cache或up-s4/tmp，仍在当前workspace。

| 实际命令 | 最终结果 | 退出码 | 日志 |
| --- | --- | ---: | --- |
| `node scripts/test-enhance-batch.mjs` | 通过 | 0 | `work/build-cache/up-s5/seedvr/test-enhance-batch/command-final.log` |
| `node scripts/test-enhance-batch-runtime.mjs` | 通过 | 0 | `work/build-cache/up-s5/seedvr/test-enhance-batch-runtime/command-final.log` |
| `node scripts/test-local-mcp-processing.mjs` | 通过 | 0 | `work/build-cache/up-s5/verification/test-local-mcp-processing/command.log` |
| `node scripts/test-agent-derived-goalrun-enhance.mjs` | 通过 | 0 | `work/build-cache/up-s5/seedvr/test-agent-derived-goalrun-enhance/command-final.log` |
| `node scripts/test-agent-derived-availability.mjs` | 通过 | 0 | `work/build-cache/up-s5/seedvr/test-agent-derived-availability/command-final.log` |
| `node scripts/test-agent-ctx-enhance-requirement.mjs` | 通过 | 0 | `work/build-cache/up-s5/seedvr/test-agent-ctx-enhance-requirement/command-final.log` |
| `node scripts/test-agent-planreq-coverage.mjs` | 通过 | 0 | `work/build-cache/up-s5/seedvr/test-agent-planreq-coverage/command-final.log` |
| `node scripts/test-enhance-engines.mjs` | 通过 | 0 | `work/build-cache/up-s5/seedvr/engines-final2.log` |
| `node scripts/test-enhance-seedvr.mjs` | 通过 | 0 | `work/build-cache/up-s5/seedvr/implementation.log` |
| `node scripts/test-enhance-batch-ui.mjs` | 通过 | 0 | `work/build-cache/up-s5/seedvr/batch-ui.log` |
| `node scripts/test-enhance-visibility.mjs` | 通过 | 0 | `work/build-cache/up-s5/seedvr/visibility.log` |
| `node scripts/test-enhance-model.mjs` | 通过 | 0 | `work/build-cache/up-s5/seedvr/model-final.log` |
| `node scripts/test-enhance-vosr.mjs` | 通过 | 0 | `work/build-cache/up-s5/verification/test-enhance-vosr/command.log` |
| `node node_modules/typescript/bin/tsc --noEmit` | 通过 | 0 | `work/build-cache/up-s5/verification/tsc/command.log` |
| `node scripts/test-enhance-seedvr-video-workflow.mjs` | 通过 | 0 | `work/build-cache/up-s5/verification/test-enhance-seedvr-video-workflow/command.log` |
| `node scripts/test-enhance-skin-texture.mjs` | 通过 | 0 | `work/build-cache/up-s5/verification/test-enhance-skin-texture/command.log` |
| `node scripts/test-capability-meta.mjs` | 通过 | 0 | `work/build-cache/up-s5/verification/test-capability-meta/command.log` |
| `node scripts/test-agent-capability-coverage.mjs` | 通过 | 0 | `work/build-cache/up-s5/verification/test-agent-capability-coverage/command.log` |
| `node scripts/test-agent-derived-registry.mjs` | 通过 | 0 | `work/build-cache/up-s5/verification/test-agent-derived-registry/command.log` |
| `node scripts/test-enhance-seedvr-video.mjs` | 通过 | 0 | `work/build-cache/up-s5/verification/test-enhance-seedvr-video/command.log` |
| `node scripts/test-background-repair-runtime.mjs` | 通过 | 0 | `work/build-cache/up-s5/verification/test-background-repair-runtime/command.log` |
| `node scripts/test-background-fit.mjs` | 通过 | 0 | `work/build-cache/up-s5/verification/test-background-fit/command.log` |
| `node --experimental-strip-types src/core/skinTextureLocal.test.ts` | 通过 | 0 | `work/build-cache/up-s5/verification/skinTextureLocal/command.log` |
| `node scripts/test-run-task-coverage.mjs` | 通过 | 0 | `work/build-cache/up-s5/task-coverage-final.log` |
| `node scripts/test-background-repair-ui.mjs` | 通过 | 0 | `work/build-cache/up-s5/verification/test-background-repair-ui/command.log` |
| `node scripts/test-vector-background.mjs` | 通过 | 0 | `work/build-cache/up-s5/vector-regression/test-vector-background/command.log` |
| `node scripts/test-vector-background-candidate.mjs` | 通过 | 0 | `work/build-cache/up-s5/vector-regression/test-vector-background-candidate/command.log` |
| `node scripts/test-vector-structured-panel.mjs` | 通过 | 0 | `work/build-cache/up-s5/vector-regression/test-vector-structured-panel/command.log` |
| `node scripts/test-vector-structured-corrections.mjs` | 通过 | 0 | `work/build-cache/up-s5/vector-regression/test-vector-structured-corrections/command.log` |
| `node scripts/test-vector-structured-gradient.mjs` | 通过 | 0 | `work/build-cache/up-s5/vector-regression/test-vector-structured-gradient/command.log` |
| `node scripts/test-vector-svg-audit.mjs` | 环境缺失：历史SVG夹具0/11；相关测试/审计模块无改动 | 1 | `work/build-cache/up-s5/vector-regression/test-vector-svg-audit/command.log` |
| `node scripts/test-vector-structure-review.mjs` | 通过 | 0 | `work/build-cache/up-s5/vector-regression/test-vector-structure-review/command.log` |
| `npx tsc --noEmit` | 通过 | 0 | `work/build-cache/up-s5/tsc-final.log` |
| `node scripts/test-vector-background-ui.mjs` | 通过 | 0 | `work/build-cache/up-s5/ui-final.log` |

## 基线、修复过程与限制

任务开始的test-run-task-coverage退出1，已复现为FaceUpDAT等新增异步入口未入合并清单，现按实际AST恢复通过；没有删其他功能条目绕过。manifest-changes.json保存逐项差异和归属审计。生成步骤node scripts/test-run-task-coverage.mjs --write-inventory退出0，不当作业务通过。

新增背景候选测试先以缺少svg-background回读退出1；核心测试先以能力缺失退出1。UI开发中的两次失败是定位器把tooltip/弹层标题当成按钮无障碍名称；增加明确aria-label后最终通过，未降低业务断言。全部初次日志保留。

历史test-vector-svg-audit退出1：docs/qa/svg-structure-20261103只有README.md，要求11份SVG实际0份；4/5断言通过，相关脚本和安全审计模块无diff。本次新增输出另外已走真实严格门和浏览器渲染，未把历史夹具缺失当通过。

公共brief引用的docs/superpowers/plans/2026-11-15-momo-upscale-upgrade.md本工作区缺失；按本轮完整规格和up-s4复用合同推进。未请求外部编码服务或媒体模型。未运行真实用户素材/GPU、完整Cargo构建或Photoshop/Illustrator原生回开；Rust改动为原先up-s1～s4所有，主仓后续需由宿主重建并补实际GPU/原生软件验收。

SVG背景明确上限4095对象、1600万像素/单边16384；样式表/滤镜/混合效果等保守拒绝。新底板铺画板，透明区域也会填色；已彻底缺失的前景几何不能恢复。smooth只做最近线性/径向近似且明示。Agent/MCP背景自动操作未接入，仍需人工选择确认。

## 收尾检查与缓存

`git diff --check`退出0。AGENTS第一行之后与任务前快照逐字节一致；B所列19个受测源文件/测试/文档SHA全部与最终状态一致。没有扩大系统词预算或新建完整Cargo target。

按项目收尾要求核查了本任务临时/编译缓存目标：全部在当前工作区up-s5内、无链接点，node_modules条目27。后续删除命令在创建进程前被自动审批审查以`blocked by policy`拒绝，未给出更具体理由；未实际删除、未更换工具或命令绕过。释放空间0，缓存与全部证据保留；候选目录及大小见cleanup-inventory.json。新任务不得据此声称已清理。
