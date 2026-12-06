# ux-d 交付记录

工作区 `G:/Project/momo-wt/ux-d`。只使用本机后台工具和内置子代理；未委派外部服务，未运行 cx、独立 Codex CLI、真实模型、ComfyUI 或用户软件，未提交、推送。构建、测试、缓存、TEMP/TMP/TMPDIR 和证据均留在本工作区的 G 盘 `work/build-cache/ux-d/`。界面测试使用隔离浏览器和本地替身，端口限定 1760–1779；支持时采用不监听端口的离线路由。

## 改动摘要

- `src/core/nodeEdit.ts`：裁剪、宫格拆出、分镜组创建/拼接、原位调整尺寸在成品落定后收录；后台切板仍归原画布。去噪、标记的收录改用实际操作标签和明确归属。单张按内容复用，多张按稳定组/格子槽位替换。取消及成品所有权失效不收录，图库失败单独进入报错中心。补通用手动收录函数。局部重绘/扩图原始输出补归属并在收录前核验任务，保留原始模型结果与合成成品合同。
- `src/core/stores/assetStore.ts`：仅显式 `deduplicate:true` 的编辑收录启用实际字节 SHA-256、排队防并发重复及同槽复用；成组的相同像素仍各占一槽。普通生成的版本语义、严格原任务登记和旧标签读取保持原合同。
- `src/core/localEditLandingAssets.ts`、`partsAssembly.ts`、`vectorRebuild/apply.ts`：补已提交的拆件成员组和应用后的矢量 PNG，覆盖原位替换及新节点；不为图库重新渲染整幅大图。`backgroundRepairRuntime.ts`、`SemanticCutoutCard.tsx`：既有收录补来源、画布/节点、去重及守卫；抠图预览不收录。
- `src/modules/canvas/NodeEditMenu.tsx`、`EditPanels.tsx`：高清五项顺序、分组、名称和说明统一，付费说明移出名称；通用图片菜单补手动收录入口。`src/ui/icons.tsx` 增补独立 VOSR 图标，并统一五项独立图标。
- 显示接线：`src/core/types.ts` 的 `ENHANCE_ENGINES` 仅修改显示名；`comfyVosr2.ts`、`enhanceVosr.ts`、`runner.ts` 和 `nodes/EnhanceLocalNode.tsx` 同步当前 VOSR 状态/摘要名称。**不改 engine 值和 selfSig；VOSR 资产的既有 model 版本标签继续使用并正确展示。**
- `src/core/agentRuntime/derivedCapabilities/enhanceLocal.ts`、`capabilityCoverage.ts`：同步菜单动作名称，避免改名后覆盖守卫误认未登记动作。
- `src/modules/canvas/nodes/ImageNode.tsx`：复用现有悬停 title 展示 `reportDetail` 的「已存入资产库」，不改工具条结构、不增加弹窗。
- 新增测试：`test-node-edit-assets.mjs`、`test-edit-asset-dedup.mjs`、`test-node-edit-assets-ui.mjs`、`test-local-edit-landing-assets.mjs`、`test-enhance-menu-names.mjs`。受影响编辑/增强/拆件/抠图/矢量测试更新断言或明确隔离新收录执行边界，未删除业务断言、未放宽阈值。
- 使用说明：更新 `docs/使用说明/MOMO超清增强-使用说明.md`、`背景修复.md`，新增 `编辑结果与资产库.md`。

未改 `SmartCanvas.tsx`、`GenConfigPanel.tsx`、`Workspace.tsx` 或 NodeShell 工具条结构。新增/少量修改的上述显示接线、ImageNode 和落地模块是完成本任务所需的最窄路径。

## 收录清查：直接图片编辑

「之前」为本轮修改前；标签均指新收录。旧资产不迁移或重命名。

| 编辑操作 | 之前是否收录 | 本轮结果 | model | prompt | 分组 |
| --- | --- | --- | --- | --- | --- |
| 裁剪到新节点 | 否 | 补齐，前台/切板后台均收录 | 裁剪 | 来源标题/原提示词 · 裁剪 | 单张 |
| 宫格切分/全部拆出 | 否 | 补齐 | 宫格切分 行×列 | 来源 · 宫格切分 行×列 | 同源、操作、切割线的稳定 groupId；tile-r1c1 等槽位，首张封面 |
| 创建分镜组 | 否 | 补齐，包括单格、选择顺序和后台 | 创建分镜组 | 来源 · 创建分镜组 | 稳定 groupId；按真实行列 tile-rNcN，首张封面 |
| 分镜组拼接 | 否 | 补齐，原组/源图已变化则不采用；切板不写错板 | 分镜拼接 | 原组标题 · 分镜拼接 | 一张拼接成品 |
| 就地调整尺寸 | 否 | 补齐，保留原资产；尺寸不变的无操作不新增成品 | 调整尺寸 宽×高 | 来源 · 调整尺寸 宽×高 | 单张 |
| 本地去噪 | 是，MOMO 本地工具 · NAFNet | 补实际标签、来源、输出节点和画布 | 本地去噪 | 来源 · 本地去噪：强度 · 本地去噪 | 单张 |
| 标记合成 | 是，MOMO 本地工具 | 补实际标签、来源、画布和按内容去重 | 标记合成 | 来源 · 图片标记：合成说明 · 标记合成 | 单张，原位写回后收录 |
| 局部重绘/标注重绘 | 是，原始模型结果＋合成时的最终图 | 保留并补原画布/节点和收录前守卫 | 所选模型卡名称 | 原始结果：原提示词 · 模型原始输出；成品：来源 · 局部重绘：提示词 · 模型名 | 请求原本单张；公共收尾多张时同组 result-N |
| 扩图 | 是，同上 | 保留并补归属/守卫 | 所选模型卡名称 | 同上，成品操作为扩图 | 同上 |
| 元素重绘/元素改字 | 是 | 保留，来源、节点与画布补齐；写回图层的成品收录 | 所选模型卡名称 | 来源 · 元素重绘/元素改字：要求 · 模型名 | 单张，公共收尾多张时同组 |

其余操作的完整逐项清查见 [landing-audit.md](landing-audit.md)：背景修复（新节点/替换图层）、本地/VOSR/矢量/分区/模型接续各放大方式、退役 SeedVR2、抠图、旧矢量与现代候选、应用 PNG、智能合成输出/融合、拆件各中间件及最终组装、文件导出，均列出之前/之后、真实 model/prompt 和组槽字段。

没有发现资产库「自动收录」开关。设置「自动保存」只影响磁盘导出，沿用其原合同，不新增设置。

## 高清菜单与功能核查

| 顺序/分组 | 名称 | 点击/确认后 | 预选/是否运行 | 条件与提示 |
| --- | --- | --- | --- | --- |
| 1 放大 | 本地放大 | 新建并连线同一 enhanceLocal 放大节点 | 缺省 local；不运行，可在方式中切换 | 浏览器允许建节点，实际本地推理仅桌面版 |
| 2 放大 | VOSR 超分 | 原图尺寸校验后新建同一放大节点 | vosr、按原图4倍目标；不运行，可改方式 | 点击不联系 ComfyUI；方式面板与运行前核 ComfyUI/插件/权重。失败不换方式或重投 |
| 3 放大 | 模型重绘 | 先打开参数卡，确认创建同一放大节点 | model、所选倍率/侧重/绘画模型；不自动计费运行 | 按次计费放在说明，不再写进名称；浏览器按既有输出上限降级 |
| 4 清理 | 本地去噪 | 打开强度卡；手动运行后输出新连线图片 | 保持原尺寸；原图不动 | 浏览器菜单禁用并解释；透明图在实际像素检查时拒绝，卡片明示仅全不透明 |
| 5 清理 | 背景修复 | 打开保护/预览卡；确认后新图片，图层模式可替换该图层 | 保持原尺寸；不自动运行 | 源图未加载时禁用；透明/前景按背景修复保护合同处理 |

前3项与后2项用既有小标题「放大」「清理」区分，5个图标互不相同。名称按指定保留 `VOSR` 品牌（因此该项不是四个汉字），其余4项均四字。完整代码/替身核查、禁用原因与测试详情见 [menu-report.md](menu-report.md)。

## 手动入口与明确边界

- 普通图片已有右键「保存到资产库」，继续保留。
- 通用带图节点新增 **编辑 → 更多工具 → 存入资产库**；智能合成、矢量和导演台封面仅提供收录，避免开放不受支持的原位编辑。主图与预览同源，运行中或图片无效禁用，点击后冻结内容/画布，所有权失效不收录。
- **位置偏差**：需求希望新增在右键或保存下拉；这些统一接线位于本次明确禁止修改的 SmartCanvas/NodeShell，且各节点现有「保存」为直存磁盘按钮。本轮在允许修改的既有编辑菜单完成全图入口。若必须统一为右键位置，需要主协调者在其负责的 SmartCanvas 集成；本工作区没有越界修改。
- SVG 候选仍按已有明确合同手动收入矢量分类；应用后的 PNG 现已自动收录。
- 既有本地/分区/模型接本地放大的生产门禁失败结果留在节点，不自动当成交付成品收录；可人工检查后手动保存。
- 智能合成桌面版的既有流程先保存持久资产再发布输出，收录失败会使本次更新输出失败。本轮不擅自改该既有产品行为，留主协调者判断。
- 原有放大节点按运行版本收录（矢量放大每次一个随机批次），未全局改变既有生成/放大版本策略。本轮新增及修正的直接本地编辑收录显式启用内容去重。现有旧资产的旧指纹和标签不做迁移。

## 验证命令和退出码

| 命令 | 最终结果 | 退出码/证据 |
| --- | --- | --- |
| `npx tsc --noEmit` | 最终工作区通过 | 0，tsc-final.log；仅 npm 既有 store-dir 提示 |
| `git diff --check` | 通过 | 0；只有 Git 的 LF/CRLF 提示 |
| `node scripts/test-node-edit-assets.mjs` | 22场景：全部补齐路径、后台归属、稳定组槽/重做、取消、失权、收录失败、手动收录 | 0，node-edit-assets.log |
| `node scripts/test-edit-asset-dedup.mjs` | 最终10项：内容、并发、类型、组槽替换、新插入/命中封面、跨板隔离、失败恢复与守卫 | 0，dedup-final.log、asset-dedup/results.json；详见 dedup-report.md |
| `node scripts/test-node-edit-assets-ui.mjs` | 真实裁切→真实collect→真实资产库；重做仍9个原ID、只写9份文件；三主题/窄窗；无页面错误和外部请求 | 0，assets-ui-final.log、assets-ui/results.json |
| `node scripts/test-node-image-writeback.mjs` | 22项，原位槽/撤销兼容 | 0，writeback-final.log |
| `node scripts/test-node-image-editing.mjs` | 预览/编辑/引用同源 | 0，node-image.log |
| `node scripts/test-edit-resolution-compose.mjs` | 几何/像素/原始模型图/合成/选模/取消相关回归 | 0，resolution.log；已有 esbuild import.meta/CJS 提示 |
| `node scripts/test-agent-derived-local-chain.mjs` | 117条完整本地编辑链路断言 | 0，local-chain.log |
| `node scripts/test-local-edit-landing-assets.mjs` | 9项，含真实拆件组装提交/重做和生成结果槽 | 0，landing-final.log |
| `node scripts/test-scene-runtime.mjs` | 既有合成异步生命周期与源变化/停止保护通过 | 0，scene-regression.log |
| `node scripts/test-agent-static-registration-durable.mjs` | 8项，严格登记/落盘/恢复兼容 | 0，dedup-report.md 对应日志/JSON |
| `node scripts/test-enhance-engines.mjs --no-listen` | 完整45项，自动续跑模型重绘28项 | 0，menu-engines-final.log、menu-engines-final/evidence/ |
| `node scripts/test-enhance-visibility.mjs --no-listen` | 10项 | 0，menu-visibility.log |
| `node scripts/test-enhance-vosr.mjs` | 9项，仅协议/像素替身 | 0，menu-vosr.log |
| `node scripts/test-background-repair-ui.mjs` | 7项，真实Worker/界面；1760监听 | 0，menu-background.log |
| `node scripts/test-background-repair-runtime.mjs` | 21项 | 0，background-runtime.log |
| `node scripts/test-vector-rebuild-lifecycle.mjs` | 47项 | 0，vector-lifecycle.log |
| `node scripts/test-semantic-cutout-flow.mjs` | 含采用元数据/预览不收录与三主题/窄窗 | 0，cutout-flow.log |
| `node scripts/test-parts-assemble.mjs` / `test-parts-fingerprint.mjs` / `test-parts-export.mjs` / `test-parts-cross-origin.mjs` | 13/11/35/17项或组 | 均0，各同名日志；landing-audit.md |
| `node scripts/test-enhance-menu-names.mjs` / `test-agent-capability-coverage.mjs` / `test-agent-task-display-title.mjs` | 名称/图标/分组及覆盖接线 | 均0，menu-report.md |
| `node scripts/test-enhance-batch-ui.mjs` / `test-g26-edit-ui.mjs` / `test-image-caption-ui.mjs` | 受影响UI，最后分别通过；配字15/15 | 均0，menu-* 对应日志；menu-report.md |

初轮失败单独记录：新增收录测试先在原代码上因0次收录失败，确认回归能抓住原问题；去重测试先在原实现上失败。增强测试旧名称/多匹配选择器已按新行为修正，最终完整跑通过。纯拆件测试缺新收录边界替身已补并通过。配字UI首次启动等待超时，0业务用例且无页面错误，增加启动诊断后在原缓存/原端口复跑15/15；没有把首次超时算通过。上述不作为基线产品缺陷，也没有缩减断言门槛。

未跑整套回归、完整打包、Rust/GPU/真人/真实付费模型/用户ComfyUI、原生桌面及Photoshop/Illustrator回开，符合本worker约束。所有报告仅覆盖替身协议、实际本地像素/组件和代码检查范围。

## 截图与视觉复核

- 高清菜单三主题及窄窗：`menu-engines-final/evidence/quality-menu-{light,dark,black,narrow}.png`。
- 放大方式下拉三主题及窄窗：`menu-engines-final/evidence/model-engines-{light,dark,black,narrow}.png`。
- 资产库切图叠卡/展开三主题：`assets-ui/assets-group-{light,dark,black}.png`、`assets-group-open-{light,dark,black}.png`；760px黑色窄窗：`assets-group-open-black-760.png`。
- 已实际查看浅色高清菜单、黑色方式下拉、浅色资产组和760px黑色资产组：分组与图标清楚，窄窗成员区沿既有滚动行为展示，无新横向溢出。截图为本地夹具，非真实模型或用户项目。

## 旧画布兼容

旧节点缺 `engine` 仍走 local，旧印刷节点缺DPI仍按300；已有 SeedVR2 图片只保留历史成品且拒绝重跑，视频入口不受影响。旧资产 model/prompt、签名、原始成品和现有文件不迁移。就地尺寸/重绘/替换图层仍进原撤销合同；自动收录留下的是新成品，原资产不删除。多图本地编辑重做仅更新其稳定分组槽位。

## 缓存收尾

按项目收尾规则尝试删除本轮自建 `tmp`、各测试 `vite` 和 `chrome-cache` 临时缓存，命令包含绝对路径边界、链接点和依赖条目数检查，但整条命令在启动前被执行策略拒绝，仅返回 `blocked by policy`。没有实际删除任何内容，也没有换工具、命令或权限绕过。缓存和证据全部保留在本工作区，主协调者可按现有清理规则统一收尾；README、日志、JSON和截图应保留。没有清理用户原缓存或共享依赖。
