# ux-k 样式历史审计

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
