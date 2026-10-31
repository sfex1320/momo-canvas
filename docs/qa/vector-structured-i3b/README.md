# I3b 结构化重绘界面、结构校对与部件编辑验收

日期：2026-10-31。工作区：G:/Project/momo智能画布。

## 实现与边界

- 新草稿默认结构化重绘，标准容差1；已有草稿及换图沿用原引擎。卡片标题只写“结构化重绘”，旁边保留推荐标签。
- 同类两个部件按检测框中心横坐标命名为左/右（观看者视角）；三个以上从左到右编号。id不变。图层、说明、Markdown与SVG data-part同源。I3a旧候选打开时只迁移名称与连接说明，先验证原SVG，保持原几何和引擎。
- 选中并显示锚点自动定位，按检测框四周各15%边距缩放，受舞台既有25%–800%限制。双击部件名同时定位并进入改名；Enter确认、Esc取消且不会关闭面板。
- 编号按每条路径平均相邻点距≥16屏幕像素显示，再进行标签避让；密集处仅显示点。悬停显示编号、平滑/转角类型及角度。复合路径不再重复渲染或计数。
- 可见摘要只统计外轮廓点数、面、内部笔触；实际连接对象用于“压在…”和“与…的连接处”，名称去重。顺序为外轮廓→面→内部笔触→连接处→遮挡补全。不可见补全在面板及Markdown中默认折叠。
- 核心漏黑/多黑显示百分比，以源核心黑/源核心白蓝分别为分母；像素数及分母放InfoTip。旧稿缺少分母时显示“—”并提示重新生成，不伪造百分比。
- 第③步加入结构校对：原图拖有向分界线/鞋带框，相交检测框候选使用带图标PopSelect；保存、逐条删除、按校对重生成。源像素取整，先拒绝越界；引用保留原检测类别与中心，改名不影响定位。校对保存在草稿和生成候选中，并显示“含人工校对 N 条”。
- 行内改名和上下移保存在候选及导出SVG中。上下移只交换相邻两部件的z值（保留原间隙）；鞋带不得低于所属鞋。移动、改名、调层共用面板内撤销/重做，回开保留编辑结果。撤销历史仅限当前面板会话，采用不可变快照引用，避免逐次深拷贝整份几何历史。

## joint-rim / joint-face 调查与拟合结果

它们不是未经拟合的原始像素轨迹，而是上层口沿向下层搭接的**黑色材料边**和**白色内芯**。两者一起随上层部件移动，减少两条独立抗锯齿边界透底。原实现已经调用与外轮廓相同的fitPath/DP最少分段拟合，但固定容差0.3px，导致高点数；原说明还把compoundPath汇总锚点和subpaths重复相加。

本轮只让这两类连接路径采用当前外轮廓容差（0.5/1/1.5），仍使用原DP拟合、bias=0.08和0.3px单侧限制；不可见补全的0.3px拟合、安全距离、延伸深度及其它算法全部保持。structured/仅改occlusion.ts的参数及pipeline.ts传参。

前后实测使用同一栅格后端、同一输入。测试通过bundle加载钩子恢复旧联结容差，**没有覆盖产品源码或旧P2c证据**。所有非联结路径的完整几何逐字段相同。如下百分比均为百分数，非0–1比例。

| 输入 | 核心漏黑 前→后 | 核心多黑 前→后 | MAE 前→后 | MAE增量 |
|---|---:|---:|---:|---:|
| 画板 1 无校对 | 0.028510% → 0.028510% | 0.014057% → 0.014217% | 2.015520 → 2.024119 | 0.008599 |
| 画板 1 I1b校对 | 0.026609% → 0.026609% | 0.014057% → 0.014377% | 2.036712 → 2.045325 | 0.008613 |
| 画板 2 无校对 | 0.003909% → 0.003909% | 0.007467% → 0.007784% | 2.640714 → 2.644144 | 0.003430 |
| 画板 3 无校对 | 0.005057% → 0.005057% | 0.027904% → 0.028391% | 2.354723 → 2.360319 | 0.005595 |

四组核心漏黑、多黑均≤0.5%，MAE增量均≤0.05。[完整实测与更新基线](baseline.json)，[实测日志](../../../work/build-cache/vr-i3b-tests/test-vector-structured-joints.mjs.log)。浏览器的抗锯齿与Node后端略有不同，界面百分比使用该次Worker的实际测量，不能与离线像素计数混为一个后端。

### 各部件点数（总点数；括号为联结路径点数）

#### 画板 1 · 不加校对

| 部件 | id | 修改前 | 修改后 |
|---|---|---:|---:|
| 主体 | `part-body-1` | 83（0） | 83（0） |
| 腿（右） | `part-leg-1` | 233（0） | 233（0） |
| 腿（左） | `part-leg-2` | 112（0） | 112（0） |
| 手臂（右） | `part-arm-1` | 116（0） | 116（0） |
| 手臂（左） | `part-arm-2` | 173（0） | 173（0） |
| 袜子（右） | `part-sock-1` | 225（173） | 93（41） |
| 袜子（左） | `part-sock-2` | 149（101） | 69（21） |
| 手（右） | `part-hand-1` | 192（73） | 138（19） |
| 手（左） | `part-hand-2` | 213（94） | 150（31） |
| 鞋（左） | `part-shoe-1` | 153（0） | 153（0） |
| 鞋（右） | `part-shoe-2` | 328（0） | 328（0） |
| 鞋带（左） | `part-shoelace-1` | 215（0） | 215（0） |
| 鞋带（右） | `part-shoelace-inferred-part-shoe-2` | 215（0） | 215（0） |
| 文字 | `part-text-1` | 916（0） | 916（0） |

#### 画板 1 · 含I1b校对

| 部件 | id | 修改前 | 修改后 |
|---|---|---:|---:|
| 主体 | `part-body-1` | 83（0） | 83（0） |
| 腿（右） | `part-leg-1` | 138（0） | 138（0） |
| 腿（左） | `part-leg-2` | 59（0） | 59（0） |
| 手臂（右） | `part-arm-1` | 116（0） | 116（0） |
| 手臂（左） | `part-arm-2` | 173（0） | 173（0） |
| 袜子（右） | `part-sock-1` | 289（72） | 236（19） |
| 袜子（左） | `part-sock-2` | 213（55） | 176（18） |
| 手（右） | `part-hand-1` | 192（73） | 138（19） |
| 手（左） | `part-hand-2` | 213（94） | 150（31） |
| 鞋（左） | `part-shoe-1` | 238（85） | 184（31） |
| 鞋（右） | `part-shoe-2` | 470（142） | 374（46） |
| 鞋带（左） | `part-shoelace-1` | 215（0） | 215（0） |
| 鞋带（右） | `part-shoelace-inferred-part-shoe-2` | 148（0） | 148（0） |
| 文字 | `part-text-1` | 916（0） | 916（0） |

#### 画板 2 · 不加校对

| 部件 | id | 修改前 | 修改后 |
|---|---|---:|---:|
| 主体 | `part-body-1` | 318（0） | 318（0） |
| 腿（左） | `part-leg-1` | 62（0） | 62（0） |
| 腿（右） | `part-leg-2` | 86（0） | 86（0） |
| 手臂（左） | `part-arm-1` | 46（0） | 46（0） |
| 手臂（右） | `part-arm-2` | 134（0） | 134（0） |
| 袜子（右） | `part-sock-1` | 230（79） | 185（34） |
| 袜子（左） | `part-sock-2` | 204（66） | 166（28） |
| 手（左） | `part-hand-1` | 161（52） | 125（16） |
| 手（右） | `part-hand-2` | 222（138） | 147（63） |
| 鞋（左） | `part-shoe-1` | 242（80） | 193（31） |
| 鞋（右） | `part-shoe-2` | 267（95） | 201（29） |
| 鞋带（左） | `part-shoelace-1` | 206（0） | 206（0） |
| 鞋带（右） | `part-shoelace-2` | 249（0） | 249（0） |
| 文字 | `part-text-1` | 740（0） | 740（0） |
| 感叹/装饰 | `part-decoration-1` | 63（0） | 63（0） |

#### 画板 3 · 不加校对

| 部件 | id | 修改前 | 修改后 |
|---|---|---:|---:|
| 主体 | `part-body-3` | 476（0） | 476（0） |
| 腿（右） | `part-leg-1` | 76（0） | 76（0） |
| 腿（左） | `part-leg-2` | 60（0） | 60（0） |
| 手臂（右） | `part-arm-1` | 49（0） | 49（0） |
| 手臂（左） | `part-arm-2` | 56（0） | 56（0） |
| 袜子（左） | `part-sock-1` | 181（63） | 133（15） |
| 袜子（右） | `part-sock-2` | 197（70） | 150（23） |
| 手（左） | `part-hand-1` | 152（57） | 112（17） |
| 手（右） | `part-hand-2` | 127（45） | 98（16） |
| 鞋（右） | `part-shoe-1` | 241（65） | 202（26） |
| 鞋（左） | `part-shoe-2` | 235（70） | 189（24） |
| 鞋带（左） | `part-shoelace-1` | 206（0） | 206（0） |
| 鞋带（右） | `part-shoelace-2` | 214（0） | 214（0） |
| 文字 | `part-text-1` | 509（0） | 509（0） |

原P2c精确点数/MAE基线受上述联结拟合影响，已更新test-vector-structured-parity.mjs：所有非联结拟合仍与P2c完全一致，联结点数及MAE按本报告固定基线精确核对，并保留漏黑/多黑及MAE增量门。无校对分支也实际运行，不将校对分支冒充自动结果。

## 实际测试

- `npx --no-install tsc --noEmit`：退出0，无类型错误。[日志](../../../work/build-cache/tmp/vr-i3b-tsc-final.log)。
- `pnpm build`：退出0，tsc及Vite通过。[最终日志](../../../work/build-cache/tmp/vr-i3b-build-final.log)。PATH未提供pnpm，使用本机已缓存10.33.2的pnpm CLI执行同一build脚本；未安装或下载。保留现有chunk体积提示。
- 新单元测试覆盖：新旧草稿默认、旧候选消歧迁移、左右/多部件编号、16px阈值、可见说明与排序、校对引用/交集/越界/缺部件/同部件/未知字段、两种校对持久化、改名与层序、SVG/Markdown、保留z间隙、鞋带约束、撤销重做、回开。
- 新联结测试覆盖四组真实输入，比较前后各部件点数、所有非联结路径、单侧限制、核心漏黑/多黑和MAE。
- Chrome真实面板→runner→Worker→候选：默认模式、消歧、锚点悬停、300%实际移动、移动撤销/重做、双击定位与改名、Esc取消、调层与撤销/重做、保存回开、实际SVG/Markdown下载通过；页面无未捕获错误。
- 界面实际拖画左/右踝口分界线，PopSelect选择对应腿/袜子，框选右鞋鞋带，再生成。鞋带24→20；**每个部件的点数与I1b fixture逐项完全一致**。校对在回开后仍为3条。[机器报告](../../../work/build-cache/vr-i3b-shots/report.json)，[校对草稿](../../../work/build-cache/vr-i3b-shots/corrected-draft.json)。
- 最后另用最新面板回开已保存候选，实际导出SVG逐字节相同，Markdown不可见补全折叠通过。[回开报告](../../../work/build-cache/vr-i3b-shots/reopen-report.json)。

### 逐个脚本

命令均为 `node scripts/<脚本名>`，最终42/42退出0。[结果JSON](../../../work/build-cache/vr-i3b-tests/results.json)。首轮普通候选分支误读结构化字段已修复；引擎菜单36项及相关界面/合同测试已重跑。原失败证据保留在work/build-cache/tmp/vr-i3b-engine-first-failed.log。

| 脚本 | 结果 | 日志 |
|---|---|---|
| `test-vector-engine-menu-running.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3b-tests/test-vector-engine-menu-running.mjs.log) |
| `test-vector-glyph-editor.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3b-tests/test-vector-glyph-editor.mjs.log) |
| `test-vector-rebuild-core.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3b-tests/test-vector-rebuild-core.mjs.log) |
| `test-vector-rebuild-dpi.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3b-tests/test-vector-rebuild-dpi.mjs.log) |
| `test-vector-rebuild-export-choice.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3b-tests/test-vector-rebuild-export-choice.mjs.log) |
| `test-vector-rebuild-lifecycle.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3b-tests/test-vector-rebuild-lifecycle.mjs.log) |
| `test-vector-rebuild-media.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3b-tests/test-vector-rebuild-media.mjs.log) |
| `test-vector-rebuild-native.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3b-tests/test-vector-rebuild-native.mjs.log) |
| `test-vector-rebuild-svg.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3b-tests/test-vector-rebuild-svg.mjs.log) |
| `test-vector-rebuild-template.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3b-tests/test-vector-rebuild-template.mjs.log) |
| `test-vector-rebuild-ui-actions.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3b-tests/test-vector-rebuild-ui-actions.mjs.log) |
| `test-vector-rebuild-ui.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3b-tests/test-vector-rebuild-ui.mjs.log) |
| `test-vector-reference-projective-faces.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3b-tests/test-vector-reference-projective-faces.mjs.log) |
| `test-vector-reference-projective-integration-ui.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3b-tests/test-vector-reference-projective-integration-ui.mjs.log) |
| `test-vector-reference-projective-integration.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3b-tests/test-vector-reference-projective-integration.mjs.log) |
| `test-vector-reference-projective-projection.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3b-tests/test-vector-reference-projective-projection.mjs.log) |
| `test-vector-reference-projective-redraw.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3b-tests/test-vector-reference-projective-redraw.mjs.log) |
| `test-vector-reference-projective-visibility.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3b-tests/test-vector-reference-projective-visibility.mjs.log) |
| `test-vector-reference-redraw-budget.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3b-tests/test-vector-reference-redraw-budget.mjs.log) |
| `test-vector-reference-redraw-editor-ui.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3b-tests/test-vector-reference-redraw-editor-ui.mjs.log) |
| `test-vector-reference-redraw-editor.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3b-tests/test-vector-reference-redraw-editor.mjs.log) |
| `test-vector-reference-redraw-lifecycle.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3b-tests/test-vector-reference-redraw-lifecycle.mjs.log) |
| `test-vector-reference-redraw-media.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3b-tests/test-vector-reference-redraw-media.mjs.log) |
| `test-vector-reference-redraw.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3b-tests/test-vector-reference-redraw.mjs.log) |
| `test-vector-reference-source-reference.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3b-tests/test-vector-reference-source-reference.mjs.log) |
| `test-vector-reference.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3b-tests/test-vector-reference.mjs.log) |
| `test-vector-source-notices.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3b-tests/test-vector-source-notices.mjs.log) |
| `test-vector-stage-ui.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3b-tests/test-vector-stage-ui.mjs.log) |
| `test-vector-stage-view.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3b-tests/test-vector-stage-view.mjs.log) |
| `test-vector-structure-analysis.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3b-tests/test-vector-structure-analysis.mjs.log) |
| `test-vector-structure-plan.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3b-tests/test-vector-structure-plan.mjs.log) |
| `test-vector-structure-review.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3b-tests/test-vector-structure-review.mjs.log) |
| `test-vector-structured-automatic.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3b-tests/test-vector-structured-automatic.mjs.log) |
| `test-vector-structured-corrections.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3b-tests/test-vector-structured-corrections.mjs.log) |
| `test-vector-structured-i3b.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3b-tests/test-vector-structured-i3b.mjs.log) |
| `test-vector-structured-joints.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3b-tests/test-vector-structured-joints.mjs.log) |
| `test-vector-structured-panel.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3b-tests/test-vector-structured-panel.mjs.log) |
| `test-vector-structured-parity.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3b-tests/test-vector-structured-parity.mjs.log) |
| `test-vector-structured-unit.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3b-tests/test-vector-structured-unit.mjs.log) |
| `test-vector-svg-master-import.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3b-tests/test-vector-svg-master-import.mjs.log) |
| `test-vector-text-mask.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3b-tests/test-vector-text-mask.mjs.log) |
| `test-vector-text-plan.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3b-tests/test-vector-text-plan.mjs.log) |

## 三主题截图与移动目检

全部位于work/build-cache/vr-i3b-shots/。自动定位后手部外轮廓显示18个点、3个转角242°/241°/288°，15个平滑点；面4块、内部笔触5条。连接处不再进入这个外轮廓点数摘要。

| 内容 | 云白 light | 深空蓝 dark | 深邃黑 black |
|---|---|---|---|
| 新草稿默认模式 | [light](../../../work/build-cache/vr-i3b-shots/light-mode-default.png) | [dark](../../../work/build-cache/vr-i3b-shots/dark-mode-default.png) | [black](../../../work/build-cache/vr-i3b-shots/black-mode-default.png) |
| 图层名称消歧 | [light](../../../work/build-cache/vr-i3b-shots/light-layers-disambiguated.png) | [dark](../../../work/build-cache/vr-i3b-shots/dark-layers-disambiguated.png) | [black](../../../work/build-cache/vr-i3b-shots/black-layers-disambiguated.png) |
| 定位后手部锚点 | [light](../../../work/build-cache/vr-i3b-shots/light-hand-located-anchors.png) | [dark](../../../work/build-cache/vr-i3b-shots/dark-hand-located-anchors.png) | [black](../../../work/build-cache/vr-i3b-shots/black-hand-located-anchors.png) |
| 新版绘制说明 | [light](../../../work/build-cache/vr-i3b-shots/light-instructions.png) | [dark](../../../work/build-cache/vr-i3b-shots/dark-instructions.png) | [black](../../../work/build-cache/vr-i3b-shots/black-instructions.png) |
| 300%移动前·锚点关 | [light](../../../work/build-cache/vr-i3b-shots/light-before-300-anchors-off.png) | [dark](../../../work/build-cache/vr-i3b-shots/dark-before-300-anchors-off.png) | [black](../../../work/build-cache/vr-i3b-shots/black-before-300-anchors-off.png) |
| 300%移动后·锚点关 | [light](../../../work/build-cache/vr-i3b-shots/light-after-300-anchors-off.png) | [dark](../../../work/build-cache/vr-i3b-shots/dark-after-300-anchors-off.png) | [black](../../../work/build-cache/vr-i3b-shots/black-after-300-anchors-off.png) |
| 300%移动前·锚点开 | [light](../../../work/build-cache/vr-i3b-shots/light-before-300-anchors-on.png) | [dark](../../../work/build-cache/vr-i3b-shots/dark-before-300-anchors-on.png) | [black](../../../work/build-cache/vr-i3b-shots/black-before-300-anchors-on.png) |
| 300%移动后·锚点开 | [light](../../../work/build-cache/vr-i3b-shots/light-after-300-anchors-on.png) | [dark](../../../work/build-cache/vr-i3b-shots/dark-after-300-anchors-on.png) | [black](../../../work/build-cache/vr-i3b-shots/black-after-300-anchors-on.png) |
| 分界线与部件选择 | [light](../../../work/build-cache/vr-i3b-shots/light-correction-line-part-leg-2.png) | [dark](../../../work/build-cache/vr-i3b-shots/dark-correction-line-part-leg-2.png) | [black](../../../work/build-cache/vr-i3b-shots/black-correction-line-part-leg-2.png) |
| 带图标候选菜单 | [light](../../../work/build-cache/vr-i3b-shots/light-correction-part-options.png) | [dark](../../../work/build-cache/vr-i3b-shots/dark-correction-part-options.png) | [black](../../../work/build-cache/vr-i3b-shots/black-correction-part-options.png) |
| 鞋带框选 | [light](../../../work/build-cache/vr-i3b-shots/light-correction-lace-box.png) | [dark](../../../work/build-cache/vr-i3b-shots/dark-correction-lace-box.png) | [black](../../../work/build-cache/vr-i3b-shots/black-correction-lace-box.png) |
| 含3条校对的新结果 | [light](../../../work/build-cache/vr-i3b-shots/light-corrected-result.png) | [dark](../../../work/build-cache/vr-i3b-shots/dark-corrected-result.png) | [black](../../../work/build-cache/vr-i3b-shots/black-corrected-result.png) |
| 改名与调层 | [light](../../../work/build-cache/vr-i3b-shots/light-renamed-reordered.png) | [dark](../../../work/build-cache/vr-i3b-shots/dark-renamed-reordered.png) | [black](../../../work/build-cache/vr-i3b-shots/black-renamed-reordered.png) |

已实际查看定位锚点、分界线选择、校对结果和300%移动前后截图。移动前后使用同一舞台区域和300%倍率；手的黑线、白面及内部笔触完整随动，未通过淡化其它部件遮掩结果。手臂端部仍保留不透明黑面及原白线，没有新增内部空洞；移开后可见腕部原有锯齿状接缝和部件间分离空白，**不宣称该端部已平滑重建或任意大幅移动均无缝**。本轮按约束未修改隐藏补全形状算法。

## 修改文件

| 文件 | 本轮修改 |
|---|---|
| src/core/types.ts | 草稿校对字段 |
| src/core/vectorRebuild/draft.ts | 新草稿默认、旧候选消歧迁移、校对校验/保存 |
| src/core/vectorRebuild/runner.ts | 冻结校对传给真实Worker |
| src/core/vectorRebuild/structuredCandidate.ts | 紧凑引用/指标/校对、统一命名、说明、改名/调层/历史、SVG/Markdown |
| src/core/vectorRebuild/structuredEditing.ts | 新增：相交候选、I1b引用与校对构造 |
| src/core/vectorRebuild/structured/occlusion.ts | 仅联结黑边/白芯容差参数 |
| src/core/vectorRebuild/structured/pipeline.ts | 向联结拟合传当前容差 |
| src/modules/canvas/VectorRebuildPanel.tsx | 定位、校对入口、持久化、编辑/历史、百分比、Esc |
| src/modules/canvas/VectorStructuredControls.tsx | 图层行、说明、锚点、校对PopSelect与拖画 |
| src/modules/canvas/vectorRebuild.css | 对应控件主题令牌样式 |
| scripts/test-vector-structured-i3b.mjs | 新增：本轮编辑/校对合同测试 |
| scripts/test-vector-structured-joints.mjs | 新增：前后几何与真实像素误差门 |
| scripts/test-vector-structured-parity.mjs | 联结例外的固定基线，其它几何保持精确对齐 |
| scripts/qa/vector-structured-i3b.mjs | 新增：真实Worker/界面/回开/导出/三主题截图 |
| scripts/qa/vector-i3b-suite.mjs | 新增：逐脚本执行与日志/退出码记录 |
| docs/qa/vector-structured-i3b/baseline.json | 四组前后点数和误差固定证据 |
| docs/qa/vector-structured-i3b/README.md | 本报告 |

本轮只修改以上任务文件及G盘构建/QA产物。未改Rust、其它引擎、依赖或全局配置；未下载、启动MOMO、打Tauri发行包、委派、启动嵌套Codex或提交/推送。浏览器验收为独立Vite来源和headless Chrome，不是原生Tauri GUI验收。partMasks使用既有只读标注接口；没有声称新增I2自动语义识别。没有鞋语义的几何候选不能框选鞋带，会给出中文原因；I3a旧候选需要重新生成才获得完整检测引用和新的像素分母。选择/显隐只影响预览，撤销历史仅限面板会话。
