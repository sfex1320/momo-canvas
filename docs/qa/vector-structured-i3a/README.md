# I3a 结构化重绘面板接入验收

日期：2026-10-31。工作区：G:/Project/momo智能画布。

实现：结构化重绘排在第一位，精细/标准/简洁对应0.5/1/1.5；其他引擎的保护、锁色、高清参考与文字设置在本模式隐藏，原值保留。新引擎走前端独占Worker，使用冻结原图与现有哈希、版本和CAS守卫。部件显隐及选择只属于预览；部件偏移进入候选、SVG和PNG，支持面板内撤销重做及保存回开。

## 修改文件

| 文件 | 内容 |
|---|---|
| `src/core/types.ts` | 加入 structured-redraw 引擎与结构化候选字段 |
| `src/core/vectorRebuild.ts` | 浏览器可打开草稿；既有原生执行仍由 runner 限定 |
| `src/core/vectorRebuild/draft.ts` | 新数据严格校验、原因提示、SVG一致性与5MB预算 |
| `src/core/vectorRebuild/runner.ts` | 冻结源图、真实Worker、取消/哈希/CAS守卫、PNG落库 |
| `src/core/vectorRebuild/svgAudit.ts` | 仅为图层g放行 data-part/data-z 元数据 |
| `src/core/vectorRebuild/structuredCandidate.ts` | 紧凑计划、严格字段白名单、偏移历史、SVG和Markdown |
| `src/core/vectorRebuild/structuredRender.ts` | OffscreenCanvas绘制PNG，包含各部件偏移 |
| `src/modules/canvas/VectorRebuildPanel.tsx` | 模式/设置/结果、移动保存与撤销重做、导出接线 |
| `src/modules/canvas/VectorStructuredControls.tsx` | 受控路径、锚点、手柄、图层列表、绘制说明 |
| `src/modules/canvas/vectorRebuild.css` | 主题令牌与结构化结果布局 |
| `src/modules/canvas/vectorStageView.ts` | 结构化候选的移动能力门 |
| `scripts/test-vector-rebuild-ui.mjs` | 静态验收通过AST准确限定apply函数，避免新增相邻函数误报 |
| `scripts/test-vector-structured-panel.mjs` | 严格合同、坏数据、预算、像素不变、回开和移动测试 |
| `scripts/qa/vector-structured-panel.mjs` | 真实面板/runner/Worker的Chrome端到端验收与三主题截图 |
| `docs/qa/vector-structured-i3a/README.md` | 本报告 |

本次未修改Rust或structured/内的算法文件，未新增依赖、下载、启动MOMO、执行tauri dev/tauri build、委派、提交或推送。仓库已有大量任务前修改，本清单只列本任务触及的文件。

## 类型、构建与新验证

- npx tsc --noEmit：退出0，0个错误。[日志](../../../work/build-cache/tmp/vr-i3a-tsc-final.log)。
- pnpm build：退出0，tsc与Vite构建通过。[日志](../../../work/build-cache/tmp/vr-i3a-pnpm-build.log)。PATH中无pnpm；使用本机已缓存的10.33.2版pnpm CLI执行同一build命令，没有安装或下载。
- 构建仍有现有大chunk提示，不影响成功。初次构建遇到任务外assetDragPreview.ts的类型错误；本任务未修改该文件，最终检查时错误已消失。
- 新单元测试：真实无掩码几何回退、引擎类型、严格坏数据拒绝与原因、访问器拒绝、5MB候选预算、绘制像素保持、保存回开SVG逐字节一致、移动偏移保存及撤销重做均通过。
- 结构化持久化省去源点云、优化器候选及冗余逐段文字；保留部件、受控绘制路径、锚点/手柄/角度、分段、层序、交叉依据、指标、选项、空corrections及偏移。说明按需生成。画板1的紧凑字段约0.8MB，整份候选由5MiB硬门约束；移动后也重新校验。

## 逐脚本结果

命令均为node scripts/<脚本名>，最终退出码全为0。原有39个脚本加新脚本，共40/40通过。[机器可读结果](../../../work/build-cache/vr-i3a-tests/results.json)。

| 脚本 | 结果 | 日志 |
|---|---|---|
| `test-vector-engine-menu-running.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3a-tests/test-vector-engine-menu-running.mjs.log) |
| `test-vector-glyph-editor.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3a-tests/test-vector-glyph-editor.mjs.log) |
| `test-vector-rebuild-core.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3a-tests/test-vector-rebuild-core.mjs.log) |
| `test-vector-rebuild-dpi.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3a-tests/test-vector-rebuild-dpi.mjs.log) |
| `test-vector-rebuild-export-choice.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3a-tests/test-vector-rebuild-export-choice.mjs.log) |
| `test-vector-rebuild-lifecycle.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3a-tests/test-vector-rebuild-lifecycle.mjs.log) |
| `test-vector-rebuild-media.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3a-tests/test-vector-rebuild-media.mjs.log) |
| `test-vector-rebuild-native.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3a-tests/test-vector-rebuild-native.mjs.log) |
| `test-vector-rebuild-svg.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3a-tests/test-vector-rebuild-svg.mjs.log) |
| `test-vector-rebuild-template.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3a-tests/test-vector-rebuild-template.mjs.log) |
| `test-vector-rebuild-ui-actions.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3a-tests/test-vector-rebuild-ui-actions.mjs.log) |
| `test-vector-rebuild-ui.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3a-tests/test-vector-rebuild-ui.mjs.rerun.log) |
| `test-vector-reference-projective-faces.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3a-tests/test-vector-reference-projective-faces.mjs.log) |
| `test-vector-reference-projective-integration-ui.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3a-tests/test-vector-reference-projective-integration-ui.mjs.log) |
| `test-vector-reference-projective-integration.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3a-tests/test-vector-reference-projective-integration.mjs.log) |
| `test-vector-reference-projective-projection.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3a-tests/test-vector-reference-projective-projection.mjs.log) |
| `test-vector-reference-projective-redraw.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3a-tests/test-vector-reference-projective-redraw.mjs.log) |
| `test-vector-reference-projective-visibility.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3a-tests/test-vector-reference-projective-visibility.mjs.log) |
| `test-vector-reference-redraw-budget.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3a-tests/test-vector-reference-redraw-budget.mjs.log) |
| `test-vector-reference-redraw-editor-ui.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3a-tests/test-vector-reference-redraw-editor-ui.mjs.log) |
| `test-vector-reference-redraw-editor.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3a-tests/test-vector-reference-redraw-editor.mjs.log) |
| `test-vector-reference-redraw-lifecycle.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3a-tests/test-vector-reference-redraw-lifecycle.mjs.log) |
| `test-vector-reference-redraw-media.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3a-tests/test-vector-reference-redraw-media.mjs.log) |
| `test-vector-reference-redraw.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3a-tests/test-vector-reference-redraw.mjs.log) |
| `test-vector-reference-source-reference.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3a-tests/test-vector-reference-source-reference.mjs.log) |
| `test-vector-reference.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3a-tests/test-vector-reference.mjs.log) |
| `test-vector-source-notices.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3a-tests/test-vector-source-notices.mjs.log) |
| `test-vector-stage-ui.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3a-tests/test-vector-stage-ui.mjs.rerun.log) |
| `test-vector-stage-view.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3a-tests/test-vector-stage-view.mjs.log) |
| `test-vector-structure-analysis.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3a-tests/test-vector-structure-analysis.mjs.log) |
| `test-vector-structure-plan.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3a-tests/test-vector-structure-plan.mjs.log) |
| `test-vector-structure-review.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3a-tests/test-vector-structure-review.mjs.log) |
| `test-vector-structured-automatic.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3a-tests/test-vector-structured-automatic.mjs.log) |
| `test-vector-structured-corrections.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3a-tests/test-vector-structured-corrections.mjs.log) |
| `test-vector-structured-panel.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3a-tests/test-vector-structured-panel.mjs.final.log) |
| `test-vector-structured-parity.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3a-tests/test-vector-structured-parity.mjs.log) |
| `test-vector-structured-unit.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3a-tests/test-vector-structured-unit.mjs.log) |
| `test-vector-svg-master-import.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3a-tests/test-vector-svg-master-import.mjs.log) |
| `test-vector-text-mask.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3a-tests/test-vector-text-mask.mjs.log) |
| `test-vector-text-plan.mjs` | PASS（0） | [日志](../../../work/build-cache/vr-i3a-tests/test-vector-text-plan.mjs.log) |

首轮两处失败已处理：apply静态检测原先按相邻exportSvg位置截取，错误包含新增移动函数，现改为AST定位apply；旧引擎移动按钮标题保留“共边结构”解释。两脚本重跑全部通过，初次日志与最终日志均保留。

## 隔离Chrome真实Worker与截图

入口：node scripts/qa/vector-structured-panel.mjs。只启动独立Vite验收来源与headless Chrome，不启动MOMO。TEMP/TMP/TMPDIR、Vite缓存、Chrome profile/缓存及下载均在work/build-cache/tmp。

- 转矢量测试/画板 1.png：真实面板选择模式→无掩码Worker→候选保存完整通过。
- 通过partMasks预留接口，使用已有只读标注，再以真实Worker生成手/鞋带示例：14个部件、3327个锚点、24根鞋带。此输入不是本轮自动识别，也没有偷偷加入人工结构校正。
- 列表选择→画面高亮、画面路径选择→所属部件、眼睛显隐不污染SVG通过。
- 放大后实际SVG DOM锚点中心的屏幕误差约0.000016px，小于0.5px。
- 实际鼠标拖动、Ctrl+Z/Ctrl+Y、偏移持久化、回开后文件下载与原SVG逐字节一致、Markdown下载均通过。
- 真实Worker中途取消返回canceled；运行中改图片rev返回interrupted，拒绝迟到写回；页面无未捕获脚本错误。

[机器报告](../../../work/build-cache/vr-i3a-shots/report.json)，[回开导出的SVG](../../../work/build-cache/vr-i3a-shots/reopened.svg)，[导出的绘制说明](../../../work/build-cache/vr-i3a-shots/绘制说明.md)。

截图根目录：work/build-cache/vr-i3a-shots/。

| 主题 | 模式选择 | 结果和部件 | 手部/锚点/说明 | 逐根鞋带 | 移动后 |
|---|---|---|---|---|---|
| light | [light-mode.png](../../../work/build-cache/vr-i3a-shots/light-mode.png) | [light-results.png](../../../work/build-cache/vr-i3a-shots/light-results.png) | [light-hand-anchors.png](../../../work/build-cache/vr-i3a-shots/light-hand-anchors.png) | [light-laces.png](../../../work/build-cache/vr-i3a-shots/light-laces.png) | [light-moved.png](../../../work/build-cache/vr-i3a-shots/light-moved.png) |
| dark | [dark-mode.png](../../../work/build-cache/vr-i3a-shots/dark-mode.png) | [dark-results.png](../../../work/build-cache/vr-i3a-shots/dark-results.png) | [dark-hand-anchors.png](../../../work/build-cache/vr-i3a-shots/dark-hand-anchors.png) | [dark-laces.png](../../../work/build-cache/vr-i3a-shots/dark-laces.png) | [dark-moved.png](../../../work/build-cache/vr-i3a-shots/dark-moved.png) |
| black | [black-mode.png](../../../work/build-cache/vr-i3a-shots/black-mode.png) | [black-results.png](../../../work/build-cache/vr-i3a-shots/black-results.png) | [black-hand-anchors.png](../../../work/build-cache/vr-i3a-shots/black-hand-anchors.png) | [black-laces.png](../../../work/build-cache/vr-i3a-shots/black-laces.png) | [black-moved.png](../../../work/build-cache/vr-i3a-shots/black-moved.png) |

## 已知限制

- I2语义检测尚未接入；默认仅按几何自动分块，不能声称自动认出手、鞋或逐根鞋带。partMasks是可选接口，不会下载模型。
- 沿用核心的实际遮挡补全：缺接触或层序证据时，核心可能标注“未补全”。本轮没有改算法，也不能保证任意部件移开后都没有空洞；面板保留补全/不确定项说明供复核。
- 核心漏黑、多黑和用时属于初次Worker输出；手动移动后保留原测量，不重新打分，界面提示这一点。所有结构化候选统一“待复核”。
- 撤销/重做历史仅限当前面板会话；偏移本身会保存。关面板回开保留偏移，重新建立本轮撤销历史。显隐与选择不写入候选。
- 本轮通过浏览器隔离页验证，没有原生Tauri文件对话框或桌面应用GUI验收；桌面导出沿用已有对话框/文件写入分支。
