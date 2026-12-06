# ux-k：修复图片局部重绘会话竖排回归

工作区：`G:/Project/momo-wt/ux-k`。接收基线：`b96db6e5`；样式审计比较点：`ca72a625`。未提交、未推送；未启动或重启用户MOMO、ComfyUI及其他用户软件。浏览器为隔离无头QA实例，不接管桌面，不调用真实模型或付费服务。

## 改动与结果

- `src/modules/canvas/canvas.css`：只改局部重绘/配字共享会话的宽度及外层换行。会话采用确定的`min(730px, calc(100vw - 64px))`，`flex:0 0 auto`防压缩；工具条采用确定本征宽并受视口上限约束，放不下时允许外层换行。≤1200px时，局部重绘的运行状态/通用操作排在会话上方，编辑区不被挤窄。配字排除这条媒体查询，沿用自己的410/350px表单宽度。
- `scripts/test-edit-session-layout.mjs`：新增真实`SmartCanvas → React Flow → ImageNode → NodeShell → InpaintBar/EditSurface`回归。加载真实主题/base/canvas/caption/markup样式，未覆盖被测工具条定位、宽度或换行；仅隔离持久化、图片执行与视频能力探测等外部边界。测试图本地合成，不读取用户项目。
- 本目录：本说明、[完整样式审计](style-audit.md)、[既有测试独立验收](existing-tests.md)、[截图索引](screenshots.html)、原始日志、尺寸JSON和截图。

复现与修后实测（节点240px、窗口1366px、100%缩放、Codex协议及其尺寸提示）：

| 状态 | 修前会话宽/行数 | 修后会话宽/行数 | 对照 |
| --- | --- | --- | --- |
| 未运行 | 190px / 9行 | 730px / 2行 | [修前](before/regression-idle.png) / [修后](screenshots/regression-idle.png) |
| 运行中（含真实计时与取消任务） | 190px / 9行 | 730px / 2行 | [修前](before/regression-running.png) / [修后](screenshots/regression-running.png) |

新增断言按控件真实外接矩形聚合行：≤3行；单个控件独占一行且余下超过140px空白即失败（有意独占整行的标注说明除外）；控件不能横向超出会话，整个工具条不能横向超出视口。修前两项均按预期失败，修后均通过，不依赖CSS字面量。

## 为什么曾改成100%

可核查首次出现于`4166487c`（2026-11-13，stk合并快照7），其前一快照`3249df4e`仍使用视口宽；与stk2-c的Workspace双卡片、控件受画布卡片约束的改造同批。历史交付见项目`docs/qa/stk/stk2-c/README.md`。因此“为了适配卡片边界而一并把视口宽换成父宽”是有证据支撑的推断，历史记录没有单独说明局部重绘这行的意图。不能把当前扁平快照的blame当首次修改日期。

配字并非必要原因：基础类仍为视口宽的3249快照已经有配字专属410/350px宽度。`nodeEditMarkup.css`与ca72a625无diff。全文未找到要求基础类使用100%的测试；原g26/配字宿主主动覆盖工具条为relative/fit-content，漏掉了真实absolute+left50%的收缩条件。

实际共享类仅局部重绘与配字。裁剪/切图/标记直接渲染到工具条；扩图/尺寸使用PopLayer；视频放大使用底部ed-main，均单独检查。两处ed-main/video百分比变化经1366/600px真实画布截图确认未塌缩、未横溢出，保留其卡片适配设计。全部样式清单附在本说明末尾。

## 验证命令与退出码

所有命令工作目录均为本工作区；TEMP/TMP/TMPDIR显式为`G:/Project/momo-wt/ux-k/work/build-cache/ux-k/tmp`，端口2040/2042/2050/2051。node_modules只读junction，Vite使用本任务G盘cache及runner/configFile:false，不写入共享依赖。

| 命令或入口 | 退出码 | 结果/日志 |
| --- | ---: | --- |
| `npx tsc --noEmit` | 0 | [tsc.log](tsc.log)；仅npm既有store-dir环境提示，无TypeScript错误 |
| `node scripts/test-edit-session-layout.mjs --regression-only`（修前） | 1（预期） | 两项均捕获9行竖排；[baseline-test.log](baseline-test.log) |
| `node scripts/test-edit-session-layout.mjs`（最终） | 0 | 47/47，46张截图，页面异常/外部请求/执行调用均0；[layout-final.log](layout-final.log)、[完整JSON](screenshots/results.json) |
| `node scripts/test-edit-session-layout.mjs --narrow-only` | 0 | 9/9，420/360px补充检查；[narrow-test.log](narrow-test.log) |
| `scripts/test-agent-p19-layout-ui.mjs` | 0 | 三主题、组头/工具条及390px窄窗 |
| `scripts/test-comfy-local-recovery-ui.mjs` | 0 | 7项 |
| `scripts/test-g26-edit-ui.mjs` | 0 | 6/6 |
| `scripts/test-group-toolbar-runtime.mjs` | 0 | 107/107 |
| `scripts/test-image-caption-ui.mjs` | 0 | 15/15，三主题、透明/SVG、取消/迟到链路 |
| `scripts/test-multiselect-ui.mjs` | 0 | 20/20 |
| `git diff --check` | 0 | [diff-check.log](diff-check.log) |

六个既有测试的**实际命令**、退出码、日志、51张截图、CSS前后SHA、只涉及运行路径的临时副本变换，完整列于[existing-tests.md](existing-tests.md)。原测试源码/业务断言未改；配字初轮Vite504通过既有集成helper的静态预构建模式解决，多选初轮临时副本require基址遗漏已纠正。失败证据仍保留，不计为通过。

### 五个旧QA入口的已有失败（不计为本轮通过）

这些也来自指定搜索，均实际执行。仅将硬编码临时/证据目录迁到本任务、端口改到2050/2051，并把临时副本相对helper import锁回原文件；没有放宽产品断言。初次Vite依赖启动不稳定后，Comfy/ux-audit已在完整依赖预构建下重验。

| 原入口 | 最终退出码 | 原因及修前对照 |
| --- | ---: | --- |
| `scripts/qa/edit-resolution.mjs` | 1 | 旧测试替身缺当前模块的28项导出（含isTauri、errMsg、applyDenoiseLocal、saveNodeImageToAssets等），打包阶段即失败。HEAD修前样式下相同28项；[当前日志](legacy/edit-resolution/test.log)、[基线日志](legacy/baseline-edit-resolution/test.log) |
| `scripts/qa/comfy-node-display.mjs` | 1 | 等待过时按钮名`/元素.*拆层/`超时；HEAD修前样式下同一定位器失败。[当前日志](legacy/recheck-comfy-node-display/test.log)、[基线日志](legacy/baseline-comfy-node-display/test.log) |
| `scripts/qa/ui-fixes.mjs` | 1 | 缺`work/build-cache/ui-fixes-20261103/baseline/src/styles/base.css`历史夹具，ENOENT；与本次CSS无关。[日志](legacy/ui-fixes/test.log) |
| `scripts/qa/ux-audit.mjs` | 1 | 已完成13个相关状态×三主题×三宽度，共117张截图；最终旧断言仍要求视图条距底16px，与基线已有的添加坞避让上抬冲突。HEAD样式下canvas-empty三主题三宽度同样失败。[当前日志](legacy/recheck-ux-audit/test.log)、[基线日志](legacy/baseline-ux-audit/test.log) |
| `scripts/qa/planar-ui.mjs` | 1 | AST/源码检查仍从SmartCanvas中找`const measure = () => {`，基线已提取到useCanvasDockLayout，尚未进入UI检查即失败；HEAD修前样式下相同。[当前日志](legacy/planar-ui/test.log)、[基线日志](legacy/baseline-planar-ui/test.log) |

基线对照通过Vite只读加载`git show HEAD:src/modules/canvas/canvas.css`，不回写生产文件。四项对照真实进程均退出1，汇总[baseline-results.json](legacy/baseline-results.json)；ui-fixes缺文件由实际ENOENT证实。执行器为[run-legacy-qa.mjs](run-legacy-qa.mjs)，精确目录/端口替换保存在各目录runtime-adjustments.json。旧QA维护不在本次样式修复内；未将超时、跳过或启动失败算作验收成功。

## 截图矩阵

以下18张覆盖要求的所有组合，不只是抽样8张。light=云白，dark=深空蓝，black=深邃黑。节点宽由真实ImageNode的分镜尺寸入口设为240/360/520px，均为100%缩放、节点居中；工具条保持真实宿主与样式。

| 窗口宽 | 节点宽 | 状态 | 主题 | 文件 |
| ---: | ---: | --- | --- | --- |
| 1920 | 240 | 未运行 | light | [截图](screenshots/inpaint-light-1920-node240-idle.png) |
| 1920 | 240 | 运行中 | dark | [截图](screenshots/inpaint-dark-1920-node240-running.png) |
| 1920 | 360 | 未运行 | black | [截图](screenshots/inpaint-black-1920-node360-idle.png) |
| 1920 | 360 | 运行中 | light | [截图](screenshots/inpaint-light-1920-node360-running.png) |
| 1920 | 520 | 未运行 | dark | [截图](screenshots/inpaint-dark-1920-node520-idle.png) |
| 1920 | 520 | 运行中 | black | [截图](screenshots/inpaint-black-1920-node520-running.png) |
| 1366 | 240 | 未运行 | light | [截图](screenshots/inpaint-light-1366-node240-idle.png) |
| 1366 | 240 | 运行中 | dark | [截图](screenshots/inpaint-dark-1366-node240-running.png) |
| 1366 | 360 | 未运行 | black | [截图](screenshots/inpaint-black-1366-node360-idle.png) |
| 1366 | 360 | 运行中 | light | [截图](screenshots/inpaint-light-1366-node360-running.png) |
| 1366 | 520 | 未运行 | dark | [截图](screenshots/inpaint-dark-1366-node520-idle.png) |
| 1366 | 520 | 运行中 | black | [截图](screenshots/inpaint-black-1366-node520-running.png) |
| 1014 | 240 | 未运行 | light | [截图](screenshots/inpaint-light-1014-node240-idle.png) |
| 1014 | 240 | 运行中 | dark | [截图](screenshots/inpaint-dark-1014-node240-running.png) |
| 1014 | 360 | 未运行 | black | [截图](screenshots/inpaint-black-1014-node360-idle.png) |
| 1014 | 360 | 运行中 | light | [截图](screenshots/inpaint-light-1014-node360-running.png) |
| 1014 | 520 | 未运行 | dark | [截图](screenshots/inpaint-dark-1014-node520-idle.png) |
| 1014 | 520 | 运行中 | black | [截图](screenshots/inpaint-black-1014-node520-running.png) |

其余会话/相邻编辑面板各两张，均为真实宿主：

| 文件/会话 | 面板宽×高 | 横向内容超出量(px) | 截图 |
| --- | ---: | ---: | --- |
| caption-light-1366 | 591.0 × 320.5 | 0 | [截图](screenshots/caption-light-1366.png) |
| crop-light-1366 | 556.0 × 38.0 | 0 | [截图](screenshots/crop-light-1366.png) |
| gridsplit-light-1366 | 831.9 × 38.0 | 0 | [截图](screenshots/gridsplit-light-1366.png) |
| mark-light-1366 | 1053.4 × 38.0 | 0 | [截图](screenshots/mark-light-1366.png) |
| outpaint-light-1366 | 350.0 × 538.5 | 0 | [截图](screenshots/outpaint-light-1366.png) |
| resize-light-1366 | 330.0 × 166.2 | 0 | [截图](screenshots/resize-light-1366.png) |
| videoEnhance-light-1366 | 776.0 × 127.3 | 0 | [截图](screenshots/videoEnhance-light-1366.png) |
| enhanceLocal-light-1366 | 727.9 × 57.0 | 0 | [截图](screenshots/enhanceLocal-light-1366.png) |
| vectorize-light-1366 | 437.0 × 57.0 | 0 | [截图](screenshots/vectorize-light-1366.png) |
| markup-light-1366 | 911.0 × 92.5 | 0 | [截图](screenshots/markup-light-1366.png) |
| caption-black-600 | 531.0 × 327.0 | 0 | [截图](screenshots/caption-black-600.png) |
| crop-black-600 | 552.0 × 38.0 | 0 | [截图](screenshots/crop-black-600.png) |
| gridsplit-black-600 | 552.0 × 38.0 | 275 | [截图](screenshots/gridsplit-black-600.png) |
| mark-black-600 | 552.0 × 38.0 | 496 | [截图](screenshots/mark-black-600.png) |
| outpaint-black-600 | 350.0 × 538.5 | 0 | [截图](screenshots/outpaint-black-600.png) |
| resize-black-600 | 330.0 × 166.2 | 0 | [截图](screenshots/resize-black-600.png) |
| videoEnhance-black-600 | 550.0 × 165.3 | 0 | [截图](screenshots/videoEnhance-black-600.png) |
| enhanceLocal-black-600 | 550.0 × 95.0 | 0 | [截图](screenshots/enhanceLocal-black-600.png) |
| vectorize-black-600 | 437.0 × 57.0 | 0 | [截图](screenshots/vectorize-black-600.png) |
| markup-black-600 | 568.0 × 155.5 | 0 | [截图](screenshots/markup-black-600.png) |

caption是唯一其他直接共享者；1366/600及360/420px四档均在视口内。markup为同一InpaintBar的标注通道，有意独占一行的灰色说明保留。补充极窄窗截图见[screenshots.html](screenshots.html)或screenshots/inpaint-360.png、inpaint-running-360.png、caption-360.png（另有420px）。

## 交由主端判断的既有窄窗问题

- 切图600px：[截图](screenshots/gridsplit-black-600.png)，工具条可见宽552px、内容横向多275px。
- 标记600px：[截图](screenshots/mark-black-600.png)，工具条可见宽552px、内容横向多496px。

这两项不共享ne-edit-session，其nowrap与工具条规则和ca72a625一致，且不匹配本轮新增选择器。1366px下正常；本轮新增测试将其作为审计截图/几何记录，**未声称600px无溢出，也未把未作的断言算成通过**。若需要统一窄窗换行/收纳，由主端决定其交互方案；本次未扩大改动为既有工具条重新设计。其余本次diff中拿不准的ed-main/video两项已通过实测，保留原意。

## 兼容与验证范围

纯CSS修复，不改旧节点/画布数据、默认模型、任务执行/取消、撤销历史或任何存储结构。无新增依赖。截图与断言涵盖真实浏览器画布、三主题、运行/未运行、局部重绘/标注/配字及相邻面板。未跑整套回归、发行构建、原生Tauri/GPU或真实付费生成，符合本次worker分工；也不把100%缩放居中节点的检查扩大为所有屏外位置/缩放档已验。

### 缓存清理状态

本轮缓存/临时目录已完成任务根目录范围和无链接预检，记录见`cleanup-targets.json`。执行本任务目录内的原生PowerShell `Remove-Item -LiteralPath ... -Recurse -Force`时，自动审批拒绝创建进程，原因只返回`blocked by policy`。清理命令未执行，未通过其他命令或工具绕过，缓存与临时文件仍完整保留在本工作区G盘任务目录；不声称已清理或释放空间。源码、说明、截图、日志及测试结果不受影响。

## ca72a625至任务基线的完整样式清单

以下为独立只读审计原文；“当前”指**修复前任务基线**。其中两项“仍需实测”已由本说明前面的ed-main/video截图收尾，保留审计过程与证据边界。


审计基线：`ca72a625`；接收任务时当前提交：`b96db6e5`。本文由只读审计子任务完成，不修改源码、不执行模型或原生应用。主任务后续修复及截图结果由 `README.md` 记录。以下“当前”均指修复前的任务基线。

## 结论与证据边界

1. `.ne-edit-session` 的视口确定宽度被替换为 `min(730px, 100%)`，确有历史 diff；它进入 `.mnode-toolbar` 这种绝对定位、`left:50%`、未指定确定宽度的 flex 容器后，会把宽度约束交给收缩包裹父级。与任务截图中的窄列现象一致。是否精确塌到哪个尺寸由主任务真实宿主复现测量，不把静态推断当实测。
2. 实际使用 `.ne-edit-session` 的只有 `NodeEditMenu.tsx` 中的 `InpaintBar` 和 `CaptionBar.tsx`。局部重绘的“标注引导”仍是 `InpaintBar` 的通道；裁剪、切图、标记并不复用该类，扩图与调整尺寸是独立的 `PopLayer`；视频放大使用底部 `.gen-panel > .ed-main`。不能因为产品都叫“编辑”就认为它们共享相同宽度合同。
3. 配字有更高优先级的 `.ne-edit-session.ne-caption-session`，自己已规定 `min(410px, calc(100vw - 48px))`，≤600px 时为 `min(350px, calc(100vw - 48px))`。这不是基础类改为 `100%` 的必要条件。`nodeEditMarkup.css` 与 `ca72a625` 没有差异。
4. 可核查来源已经比原 brief 更明确：较早的 `3249df4e`（stk 合并快照6）和 `f0fa6a29` 仍保留视口宽；`4166487c`（2026-11-13 09:15，stk 合并快照7）首次出现该替换，同时出现 Workspace 双卡片以及若干视口宽→父级百分比的改造。`docs/qa/stk/stk2-c/README.md` 明确以 `3249df4e` 为基线，交付“两卡片布局、控件以画布卡片为边界”。因此可将这个变更定位到 stk2-c 双卡片布局整合这批改动，早于超分升级和 ux 轮。
5. 该历史报告没有单独解释“为什么局部重绘也改百分比”。“为了让控件受画布卡片边界约束而一并替换”是依据同批 diff 的推断，不能当作者的明确说明。当前分支 `git blame` 指向 `805fa6e6` 是因为它是以 `ca72a625` 为父提交的扁平基线快照，不代表修改首次发生于11月16日。
6. 没找到测试要求 `.ne-edit-session` 必须使用 `100%`、必须保留 `730px` 字面量，或依赖这次变化的源码字符串断言。既有 g26/配字测试会把工具条改为相对定位、`width:fit-content` 等，不能覆盖真实节点收缩父级的这次回归。

## 全样式 diff 范围

`git diff --name-only ca72a625 -- '*.css'` 共12个文件：`canvas.css`、`caption.css`、`generationControls.css`、`multiSelection.css`、`sticker.css`、`backgroundRepair.css`、`vectorBackground.css`，以及 `agent.css`、`autonomous.css`、`psdResults.css`、`shell.css`、`gptImage26Controls.css`。没有额外 SCSS/LESS/SASS 变化；主题和基础样式没有 diff。以下逐条筛选节点工具条、编辑会话和参数浮层相关的尺寸/换行变化；同文件内纯颜色、字体、动画等无关项不冒充布局回归。

### canvas.css：既有规则的变化

| 选择器/范围 | ca72a625 → 当前 | 判断与处理建议 |
| --- | --- | --- |
| `.ne-edit-session` | `width:min(730px,calc(100vw - 220px))` → `width:min(730px,100%)`；`display:flex`、`flex-wrap:wrap`、gap和white-space保持原样 | **明确回归候选，需修复**。把绝对定位收缩工具条当确定父宽。应恢复独立确定宽度并防止 flex 再次压缩；运行状态也需纳入实测。 |
| `.gen-panel > .ed-main` | `min-width:min(520px,calc(100vw - 48px))` → `min-width:min(520px,100%)`；`max-width:100%`不变 | **有意适配卡片的可能性高，静态不能断定观感**。该层父级 `.gen-panel:has(>.ed-main)` 本来就是 `width:max-content;max-width:calc(100% - 32px)`；存在百分比本征尺寸计算风险。保留待真实本地放大/矢量/视频等底部栏截图，不按相似字符串直接回退。 |
| `.video-enhance-panel .ed-main` | `max-width:min(980px,calc(100vw - 32px))` → `max-width:min(980px,100%)` | **卡片边界适配，需实测确认**。属于底部参数栏，不是节点编辑会话。上限应跟画布卡片；恢复纯viewport上限可能让有侧栏时溢出卡片。 |
| `.gd-main` | `width:min(1280px,calc(100vw - 48px))` → `width:1280px;max-width:100%` | **有意的Workspace卡片适配，保留**。生成主卡由上层`.gen-panel`按画布宽约束；没有重写节点工具条本体。可由参数浮层/底部栏截图确认，无证据不回退。 |
| `.workspace`、`.workspace > .canvas-wrap` | 新增绝对定位flex工作区；实际画布变为`position:relative;flex:1 1 0;min-width:0;min-height:0;overflow:hidden`，边框/圆角/留边 | **明确有意功能**。AGENTS11-13卡片规则与历史交付均确认。会导致视口宽工具条在画布边界裁切的风险，主任务需在真实Workspace下检验；不能删除卡片规范。 |
| `.workspace-panel-loading` | 新增确定侧栏宽`var(--agent-w,400px)`、`max-width:92vw` | **明确有意功能**。防助手异步加载时画布宽度二次变化，保留。 |
| `.workspace[data-layout="overlay"] > :is(.agent-panel,.gallery-dock)` | 新增覆盖回退，`max-width:calc(100% - 2 * var(--sp-2))` | **明确有意功能**。画布过窄时侧栏改覆盖，保留。 |
| `.dock`基础位置/上限 | 根据`--dock-visible-width/--dock-width`计算left → `left:50%;transform:translateX(-50%)`；max-width改为卡片百分比；bottom恢复原底距 | **明确有意改动**。ux-g已按用户要求固定图标+名称并在卡片居中；不是节点会话回归，保留。 |
| `.dock`、`.dock .dock-item`及原1280/1100媒体查询 | 可缩到44px、≤1100时8列网格 → 全尺寸60px按钮、单行`flex-wrap:nowrap`且自身横滚；删除小窗降密度/多行和为其上抬生成栏的旧规则 | **明确有意改动**。AGENTS最新11-16/11-13与ux交付均要求，不能为本次修复恢复旧网格。 |
| `.view-ctrl` | 固定bottom16 → `var(--view-bottom,16px)`；新增卡片内max-width与横滚 | **明确有意改动**。与完整添加坞冲突时整体上移，保留。 |
| `.vc-zoom-controls/.vc-zoom-compact/.vc-zoom-pop/.minimap-toggle` | 新增缩放内容包装、备用紧凑按钮、缩放浮层flex、小地图开关定位 | **有意功能**。不触及编辑条宽度；保留。 |
| `.sysmon-wrap` | 新增卡片内`right:var(--sp-4)`，去右偏移动画 | **明确有意改动**。边界迁移到卡片，不改节点条，保留。 |
| `.gen-panel`靠底注释处 | 注释更新，原`bottom:max(118px,calc(var(--dock-top,0px)+var(--sp-2)))`规则未变 | **无行为变化**。不要列为另一个宽度回归。 |

以下真实节点工具条/会话相关选择器均与`ca72a625`一致：`.mnode-toolbar`主体（absolute、left50%、max-width视口-48、nowrap）、悬停/选中/编辑可见规则、`.mnode-toolbar .icon-btn/.acts/.pop-layer/.nt-prompt/.pop-trigger`、`.nt-label/.nt-seg/.nt-brush`、`.ne-pop/.ne-menu-pop`、`.ne-outpaint`及其预览/滑杆/联动、`.ne-edit-check/.ne-edit-hint/.ne-brush`、`.mnode-toolbar:has(.ne-edit-session)`的原圆角/对齐/底部定位。裁剪/切图/标记本轮没有独立改过宽度或换行规则。

### 新会话/编辑浮层：不是旧界面被改窄

| 文件/选择器 | 新增尺寸与换行规则 | 判断与建议 |
| --- | --- | --- |
| `caption.css` `.ne-edit-session.ne-caption-session` | 确定宽410px、视口-48px兜底；≤600px时350px | **有意新增配字功能，保留专属宽度**。通用编辑会话修复不能覆盖其专属宽度。 |
| `caption.css` `.caption-heading/.caption-text/.caption-size/.caption-hint/.caption-footer` | 宽100%的分区；说明正常换行；textarea可纵向调整 | **有意的表单分区**。配字不是原来的两行工具条，不应强制两行。 |
| `caption.css` `.caption-options`及`.pop-wrap/.pop-trigger/.pt-label` | 3列`minmax(72px,1fr)`、`minmax(110px,1.6fr)`；标签min-width0、省略号、触发器100% | **有意功能**。没有把基础`.ne-edit-session`改100%的需要，窄窗仍需与右侧节点图标合并测量。 |
| `caption.css` `.caption-colors` | flex换行，所有配色位于会话100%宽度内 | **有意功能**。保留。 |
| `nodeEditMarkup.css` `.ne-edit-session .ne-channel-hint` | **无diff**；已有`flex-basis:100%;min-width:0;white-space:normal` | 标注说明本来单独占行，设计明确为防窄窗撑出。不应把这行说明算成“单控件竖排”或强制与按钮挤在一行。 |
| `backgroundRepair.css` `.ne-pop.ne-background-pop` | 新444px宽、视口-24px上限、动态视口高度-24px、内部纵滚 | **有意新增背景修复**。选择器专属，不影响InpaintBar。 |
| 同文件 `.background-repair-card .gd-more-head/.background-repair-legend/.background-repair-region-head/.background-repair-stops/.background-repair-actions` | 各自flex-wrap；actions按钮flex伸展 | **有意功能**。按内容换行，保留。 |
| 同文件 `.background-repair-fields`及表单、说明 | 2列minmax0，≤420px降1列；触发器/输入宽100%且min-width0；文字normal/anywhere | **有意窄窗适配**，没有不定父宽自引用，保留。 |
| `vectorBackground.css` `.vector-background-dialog` | 新`width:min(520px,calc(100vw - 24px))`、动态视口限高/滚动 | **有意新增SVG背景调整**。不复用节点会话。 |
| 同文件 `.vector-background`、标题/动作、列表/渐变参数、`.vector-background-radial` | 布局min-width0；标题/操作换行，列表文字省略；径向参数2列、≤520px降1列 | **有意功能**。保留。 |
| `sticker.css` `.ne-ai-pop:has(.sticker-preset-card)`、`.sticker-preset-card` | 外层fit-content，内层`min(420px,calc(100vw - 40px))`、限高纵滚 | **有意新增表情包配置**。已有独立确定宽，不依赖`.ne-edit-session`。 |
| 同文件 `.sticker-caption-row/.sticker-field`等 | minmax0网格、输入宽100%、标题省略 | **有意功能**。保留。 |
| `canvas.css` `.skin-mask-editor/.skin-mask-toolbar/.skin-mask-stage` | 新局部蒙版编辑器；工具条wrap，舞台`width:min(100%,560px)` | **有意新增VOSR皮肤质感**。独立模态内容，不等于局部重绘条。 |
| `canvas.css` `.skin-detail-pop/.skin-compare/.skin-detail-text` | 新`min(420px,视口-24px)`、2列对比、文字限高滚动 | **有意新增VOSR参数/结果说明**。视口兜底仍在，保留。 |

### 参数浮层的所有相关变化

| 文件/选择器 | ca72a625 → 当前 | 判断与建议 |
| --- | --- | --- |
| `generationControls.css` `.gd-param-pop.gp-scope > *` | 新增`flex-shrink:0` | **明确有意修复**：受限高浮层通过滚动显示，避免网格被flex压扁和标题控件覆盖。 |
| 同文件 `.gp-param-pair/.gp-param-field`及子项 | 新auto-fit网格，最小175px且被100%钳制；min-width0、标题间距；seed允许wrap，输入`flex:1 1 50px`；空区隐藏 | **明确有意功能**：参数按模型能力整理，空间不足逐步换列。不是节点会话父宽，保留。 |
| 同文件 `.gp-hidden-notice` | 新nowrap+ellipsis+overflowhidden | **有意收起已存但不支持参数**。详细内容由提示承载，保留。 |
| 同文件 `.video-params-pop .gp-dur` | 新`flex-wrap:wrap` | **有意窄窗适配**。保留。 |
| `gptImage26Controls.css` `.gpt26-controls` | 新`flex:none;align-items:start` | **明确有意修复**：禁止参数组被父flex限高压缩。 |
| 同文件 `.gpt26-frames` | 固定0.65/1.3/1三列 → auto-fit，最小95px（不大于100%） | **有意逐步换列**。保留。 |
| 同文件 `.gpt26-svg-options` | 固定2列 → auto-fit，最小150px（不大于100%） | **有意逐步换列**。保留。 |
| 同文件 `.gpt26-details` | 新全列span、grid、min-width0、空时隐藏 | **有意参数分区**。保留。 |
| `multiSelection.css` `.multi-toolbar`及子选择器 | 新fixed多选工具条、nowrap、计数/按钮flex不缩；具体动作由更多菜单承接 | **明确有意多选功能**。按视口统一一条工具条，不是原单选条被改，保留。 |
| 同文件 `.gd-param-pop.multi-action-card` | 新`width:min(330px,calc(100vw - 32px))` | **有意新增多选动作卡**，视口上限明确。 |
| 同文件 `.multi-selection-active .mnode-toolbar/.mnode-toolbar[hidden]` | 新多选时隐藏各单节点条 | **明确有意**，一份选区只显示一条工具条。与局部重绘未运行/运行布局无关。 |

`.gd-param-pop`既有400px/视口兜底、`.image-params-pop`等基础宽度本轮没有改动；不能误说所有参数浮层宽度都被换成100%。

### 其他样式文件的筛选结果

| 文件 | 相关性判断 |
| --- | --- |
| `agent.css` | 有侧栏宽`--agent-w`、min-width0、Workspace内relative、容器查询；消息/成果网格与输入工具内部重排。属于明确助手UI/卡片功能；没有`.mnode-toolbar/.ne-edit-session/.gd-param-pop`规则。作为影响画布可用宽的背景纳入，不能回退其设计。 |
| `autonomous.css` | 原窗口500媒体查询改为agent容器380、成果auto-fit、任务详情布局；仅助手内部，不控制节点编辑条/参数浮层。 |
| `psdResults.css` | 新PSD成果卡、信息栏min-width0/路径省略；不控制画布工具条。 |
| `shell.css` `.gallery-dock` | fixed侧覆盖 → relative、flex:none、292px宽的并排卡片；明确Workspace功能。只通过可用画布宽间接影响浮层，保留。 |

## 实际复用关系

| 编辑入口 | 真实容器 | 对本次基础类修复的影响 |
| --- | --- | --- |
| 局部重绘（自动/真蒙版/指令式/标注引导） | `InpaintBar` → `.ne-edit-session.gp-scope` → `NodeShell .mnode-toolbar` | 直接修复目标；Codex提示与运行状态都需覆盖。 |
| 本地配字 | 懒加载`CaptionBar` → `.ne-edit-session.ne-caption-session.gp-scope` | 唯一其他直接复用者；保留410/350专属宽度，检查整体工具条不溢出。 |
| 裁剪 | `CropBar`返回Fragment，直接进入`.mnode-toolbar` | 不共享基础类；工具条原nowrap未改。 |
| 切图 | `GridSplitBar`返回Fragment，规格另有`.gs-spec-pop` | 不共享基础类；原宽度规则未改。 |
| 标记 | `MarkBar`返回Fragment，直接进入`.mnode-toolbar` | 不共享基础类；原宽度规则未改。 |
| 扩图 | `EditMenuButton` → `PopLayer.ne-pop.gp-scope.ne-outpaint`；图上有EditSurface | 不共享基础类，350px/视口上限原样。 |
| 调整尺寸 | `EditMenuButton` → `PopLayer.ne-pop` → `ResizeCard` | 不共享基础类，原浮层规则未改。 |
| 视频放大 | `VideoEnhanceConfigPanel` → `.gen-panel.enh-config-panel.video-enhance-panel > .ed-main` | 需另验2处百分比变更，不能被`.ne-edit-session`修复覆盖或误回退。 |
| 标注通道说明 | `nodeEditMarkup.css`作用于InpaintBar内`.ne-channel-hint` | 有意独占一行说明，不是整个控制组竖排。 |

## 测试搜索与盲区

按用户要求的等价`rg`搜索：

```powershell
rg -l -g 'test-*.mjs' 'ne-edit-session|InpaintBar|mnode-toolbar' scripts
rg -l -g '*.mjs' 'ne-edit-session|InpaintBar|mnode-toolbar' scripts/qa
```

命中的6个测试入口：

- `scripts/test-agent-p19-layout-ui.mjs`
- `scripts/test-comfy-local-recovery-ui.mjs`
- `scripts/test-g26-edit-ui.mjs`
- `scripts/test-group-toolbar-runtime.mjs`
- `scripts/test-image-caption-ui.mjs`
- `scripts/test-multiselect-ui.mjs`

命中的5个QA脚本入口：

- `scripts/qa/comfy-node-display.mjs`
- `scripts/qa/edit-resolution.mjs`
- `scripts/qa/planar-ui.mjs`
- `scripts/qa/ui-fixes.mjs`
- `scripts/qa/ux-audit.mjs`

这11项是原brief相关既有脚本集合。`test-parts-p5b-suite.mjs`/`test-parts-p6c-suite.mjs`只是间接聚合`planar-ui.mjs`，不因本次纯样式任务运行整个无关套件。主任务可按独立脚本的宿主/端口需求运行，不要求每项重复新建完整构建。

全文再搜`min(730px`、`ne-edit-session.*(100%|width)`以及`assert/check`与该类同时出现：**没有任何测试断言基础类必须为100%或730字面量**。

已知覆盖盲区：

- `scripts/qa/g26-edit.tsx:32`把`.mnode-toolbar`改为`position:relative;inset:auto;transform:none;maxWidth:100%;width:fit-content`，因此不复现真实节点absolute+left50%的收缩条件。
- `scripts/test-image-caption-ui.mjs:101`也使用同类override。其232行仅检查配字条在1280/640px视口内，不含NodeShell右侧操作和真实运行状态。
- `scripts/qa/edit-resolution.tsx`虽使用真实样式与合成`.mnode`，仍没有真实NodeShell的预览/忽略/副本/删除及`MediaRunStatus`。原脚本检查操作/像素/组件视口包含，不检查行数与孤立控件。
- `scripts/qa/sticker-ui.tsx`另覆盖toolbar的`position`、`width`、`flexWrap`，但按用户指定只搜索mjs时不计为额外入口。
- 因此新回归应使用真实SmartCanvas/NodeShell、不覆盖被测工具条布局，至少覆盖节点240px、窗口1366px的未运行与运行中，并按控件外接矩形分组检查真实行数和空闲横向空间。

## 仍需主任务实测的两项

1. `.gen-panel > .ed-main` 的min-width百分比改变：真实底部栏在1366/600（必要时更窄）及侧栏场景的内容宽度与换行。现有证据足以判为卡片改造意图，但不足以仅凭CSS确定没有另一处本征尺寸塌缩。
2. `.video-enhance-panel .ed-main`的max-width百分比改变：检查实际控件是否在原预期行内/逐步换行、是否整体超出卡片。若实测正常，应保留并将截图纳入交付；若不确定，附截图供Claude决定，不扩大修复为风格重做。

本子任务未启动浏览器、不声称以上两项视觉验收通过；截图与修复完成情况以主任务README及实际图片为准。

