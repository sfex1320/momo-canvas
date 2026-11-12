# P19 paid/media 公共执行层合并记录

范围：仅写入本次分配的三个源文件与本记录；使用内置文件/命令工具。所有命令的 TEMP/TMP/TMPDIR 均明确指向 G:/Project/momo-wt/p19-paidint/work/build-cache/p19-paidint/execution。

## src/core/canvasTask/derivedRunner.ts（2 处冲突）

- 浏览器允许范围取双方并集：imageEdit、sceneComposite、relight、multiAngle。继续由 capability.source.min/max 校验真实来源数量；没有重新加回唯一图片限制，保留 sceneComposite 的 2–16 图输入。
- 保留媒体分支的中性资产来源说明 Agent，以及付费分支的原路径/assetUrl 双匹配。原 orderedIds 顺序、唯一性、新资产归属、检查前后 assertCurrent 均保留。
- 非冲突付费改动保留：原 runner 产生 policy.error 时立即返回，保留原异常分类；模型重绘摘要显示是否接续本地。

## src/core/runner.ts（1 处冲突）

- strictRunners 保留 sceneComposite、audioGen、videoDub；sceneComposite 仍只采用人工输出，不自动调用合成模型，imageEdit.mark 仍经 adoptAgentManualImage 核对真实合并证明。
- 保留付费分支的 enhanceLocal policy 透传，以及 relight、multiAngle 的严格包装和资产收录等待；imageEdit 的 outpaint/inpaint/textEdit 继续走 paidImageRequestOptions 与关键词定位账本。
- audioGen/videoDub 原实现、未知防重、单次提交、真实音轨选择、源文件 SHA、原输出新鲜性守卫未改动。gatedFlight 和来源保护未改动。

## src/modules/canvas/nodes/ImageEditNode.tsx（4 处冲突）

- 图标、标题映射同时保留 mark 与 outpaint/inpaint/textEdit。
- 原工具条位置不变：mark 继续打开人工标记编辑器；付费三操作禁用直接重新处理并提示回任务卡核对方式/费用。保存、缩略图、来源端口等控件未移动。
- 同时保留人工等待提示、付费操作说明与折叠详细记录；现有结果说明及状态继续显示。
- 静态合并未发现控件布局问题，尚未渲染截图。统一 UI 验收应覆盖 mark 等待状态/继续标记入口与三类 paid 节点的说明、折叠记录；按原门禁检查三主题及 360px。

## 验证边界

- 已检查本任务 7 处冲突全部清除，三个源文件保持 CRLF，无新增裸 LF。
- git diff --check -- <三个源文件> 退出 0。已逐段审阅实际 diff。
- 按协调者要求，未运行测试、类型检查或构建；共享依赖合并完成后由主流程统一执行。没有原生 UI、真实媒体/付费模型验收。
- 未修改共享工作区其他文件，未暂存、提交或推送。

## 合并产物 SHA-256

- src/core/canvasTask/derivedRunner.ts (5767 bytes): 8a96f0c8eaa33e44d87c949ede78f8557105a8607d21ce19ff3bc91d40f15650
- src/core/runner.ts (220428 bytes): 0c6386eb349552d2904f27b5e2435be5d71e657dc5dfe2263893c4915a568542
- src/modules/canvas/nodes/ImageEditNode.tsx (4999 bytes): fa5288799cc024cc342c96822c3698fcec62bfa754a554708d9fe0218972baa9
