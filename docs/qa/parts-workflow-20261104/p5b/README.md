# P5b 验收 · 2026-11-04

本轮完成头部收敛、Alpha 可见框编辑、三主题模式切换、文字取色及颜色调整。无委派，无提交/推送，无 Rust/导出格式改动；未启动、强杀或重启 MOMO。所有证据与失败记录位于本目录；构建/临时目录在 G 盘。

## 改动位置与审查

- `AGENTS.md`
- `src/core/types.ts`
- `src/core/partsAssemble.ts`
- `src/core/partsAssembly.ts`
- `src/core/partsText.ts`
- `src/core/partsTextColor.ts`
- `src/modules/canvas/QuickElementsPanel.tsx`
- `src/modules/canvas/PosterRebuildPanel.tsx`
- `src/modules/canvas/quickElements.css`
- `src/modules/canvas/parts/AssembleStep.tsx`
- `src/modules/canvas/parts/AssemblyPreview.tsx`
- `src/modules/canvas/parts/PartTextControls.tsx`
- `src/modules/canvas/parts/PartTextColorControl.tsx`
- `src/modules/canvas/parts/PartsModeSwitch.tsx`

测试文件：`scripts/test-parts-text-color.mjs`（新）、`scripts/test-parts-assemble.mjs`、`scripts/test-parts-text-vector-runtime.mjs`、`scripts/test-quick-elements-runtime.mjs`；辅助复现脚本为 `scripts/test-parts-p5b-suite.mjs` 与 `scripts/qa/parts-p5b-contrast.mjs`。没有新增依赖。海报面板只改头部导入与模式切换/阶段文字，其他流程逻辑保留。

[仅本轮生产改动补丁](changes.patch)相对本轮开始的源码快照生成，避免混入其他人的未提交改动；[源码前后 SHA256](changed-files.json)。types.ts 仅增加 placement.alpha 与 textConversion.colorCandidates；PosterText 未改。Zustand selector 保持直接读取既有 nodes 引用。

## 头部与可见框

共用 PartsModeSwitch，图层图标 +「拆件重绘 / 海报精修」分段控件兼作标题。头部可见「拆件重绘」只出现一次，dialog 的 aria-label 保留。海报面板以同一控件返回「拆件重绘」，阶段状态仍显示。选中项用令牌派生的紫色描边与轻底色，三主题统一；颜色/边框用 color-mix，字号、间距及过渡使用既有令牌。

设整图放置 P=(x,y,w,h)，件内归一化 Alpha A=(ax,ay,aw,ah)：

`V=(x+w·ax, y+h·ay, w·aw, h·ah)`

反向令 `W=Vw/aw, H=Vh/ah`，则 `P=(Vx−W·ax, Vy−H·ay, W, H)`。全程不取整；contain/stretch 往返误差断言 ≤1e−9。拖动/四角缩放操作 V，提交前反算 P；缩放宽高比为 `Vw·总稿宽/(Vh·总稿高)`。旧稿无 alpha 时返回整图框；手动放置也补齐当前 src 的 alpha。Alpha 不进入组装指纹。PSD/TIF 继续使用 P。

未选框仅细边和序号，选中/悬停显示名称；双部件真实组件截图及悬停断言已覆盖。

## 截图像素对比度

以下均为实际 PNG 像素读数（sRGB 线性化相对亮度比），无渐变计算样式替代。背景取按钮左上内侧，选中描边取顶部中点；文字颜色从截图中找与文字样式最接近的完整覆盖像素，计算样式仅用于定位像素。[取样方法](../../../../scripts/qa/parts-p5b-contrast.mjs)；[原始基线](before/contrast-runtime/contrast.json)、[最终读数](final/text-runtime/contrast.json)。

| 主题/宽度 | 前 背景/描边 : 头部 | 后 背景/描边 : 头部 | 选中文字 : 背景（前→后） | 未选文字 : 背景（前→后） |
|---|---|---|---|---|
| 云白 1280 | 3.27 / 3.42 | 1.12 / 4.36 | 3.29 → 13.88 | 14.13 → 14.13 |
| 云白 1440 | 3.24 / 3.42 | 1.12 / 4.36 | 3.27 → 13.88 | 14.13 → 14.13 |
| 深空蓝 1280 | 4.73 / 4.53 | 1.22 / 5.27 | 3.29 → 11.02 | 11.40 → 11.40 |
| 深空蓝 1440 | 4.77 / 4.51 | 1.22 / 5.27 | 3.27 → 11.02 | 11.40 → 11.40 |
| 深邃黑 1280 | 2.19 / 1.96 | 1.21 / 5.51 | 7.63 → 10.86 | 10.96 → 10.96 |
| 深邃黑 1440 | 2.22 / 1.96 | 1.21 / 5.51 | 7.51 → 10.86 | 10.96 → 10.96 |

最终选中描边全部 ≥3:1，选中与未选文字全部 ≥4.5:1；额外断言所有主题的选中辨识 max(背景,描边)、选中文字与未选文字均不低于基线。深邃黑的选中描边为彩色。

当前步骤③ .qe-steps 只测量、未修改：云白文字/底色 **2.89:1**（步骤底色/头部 1.08），深空蓝 **4.14:1**（1.19），深邃黑 **9.92:1**（1.33）；两种宽度前后读数一致。

## 取色算法与阈值

- 区域使用高清件像素坐标，多边形优先于框，只计 alpha ≥200 的像素，避免半透明边缘混色。
- 外侧 2px 环估计局部背景，逐通道取中位数，抵抗偶发噪点；外环超过50%低于不透明阈值则记 transparent；没有可用外环则记 null。
- 核心像素要求 8 邻域均不透明、且每个邻域的最大通道差 ≤18。±6 噪声最坏邻域差12，18留少量余量，同时排除明显的抗锯齿混色。
- 每通道16档量化步长（0..255 按步长16分桶），邻簇最大通道差 ≤24 时合并，消除量化边界和轻微噪声造成的分裂。最终颜色取该簇原始核心像素的逐通道中位数，不使用桶中心色。
- 距背景中位色最大通道差 ≤36 的簇排除；渐变背景补充外环局部颜色簇，距其 ≤24 的像素也排除。36允许渐变和局部底色波动，24与合簇尺度一致。
- 剩余核心像素最多的簇为主色，最多返回4候选，share 以剩余前景总数为分母排序。核心少于12个或不足未过滤前景的15%时回退到全部不透明前景像素；常规 confidence 约0.65..0.85，降级0.25..0.45，无前景为0。

候选存于 textConversion.colorCandidates。每条文字提供当前色块、严格 #rrggbb 输入、原生取色、候选和条件显示的 EyeDropper。非法值保留输入并提示，不写草稿；原生取色300ms防抖，松手/失焦也可提交。仅改颜色保留去字 candidate、清 rendered；已经采用且有组时，重新组装原组，保留组 ID 并更新文字成员。内容、字体与校对的原失效行为保持。

合成像素8项覆盖：黄色底+1px抗锯齿、透明白字+深描边、渐变、±6噪声、2px细笔画降级、多边形外干扰、透明阈值、候选排序/上限。黄色标牌、渐变、噪声与细笔画样例的主色逐通道误差 <3，透明白字与描边候选的精确色值断言通过。

## 命令与结果

单元/运行时项数按脚本实际结果计；类型检查/构建没有断言数量，以退出码计。快速拆件最终106=主流程58+文字矢量39+分层TIF9，其中39项也按用户要求独立执行，不把它们当成两套不同覆盖。

| 完整命令 | 改动前 退出码/通过数 | 改动后 退出码/通过数 | 原始日志 |
|---|---|---|---|
| `node scripts/test-parts-text-color.mjs` | 1 / 0（文件未新增） | 0 / 8 | [前](before/test-parts-text-color.mjs.log) · [后](final/../after/test-parts-text-color.mjs.log) |
| `node scripts/test-parts-assemble.mjs` | 0 / 10 | 0 / 13 | [前](before/test-parts-assemble.mjs.log) · [后](final/../after/test-parts-assemble.mjs.log) |
| `node scripts/test-parts-text-vector.mjs` | 0 / 9 | 0 / 9 | [前](before/test-parts-text-vector.mjs.log) · [后](final/../after/test-parts-text-vector.mjs.log) |
| `node scripts/test-parts-export.mjs` | 0 / 29 | 0 / 29 | [前](before/test-parts-export.mjs.log) · [后](final/../after/test-parts-export.mjs.log) |
| `node scripts/test-quick-elements.mjs` | 0 / 19 | 0 / 19 | [前](before/test-quick-elements.mjs.log) · [后](final/../after/test-quick-elements.mjs.log) |
| `node scripts/test-quick-elements-runtime.mjs` | 1 / 0（加载超时） | 0 / 106 | [前](before/test-quick-elements-runtime.mjs.log) · [后](final/quick-runtime.log) |
| `node scripts/test-parts-text-vector-runtime.mjs` | 0 / 22 | 0 / 39 | [前](before/test-parts-text-vector-runtime.mjs.log) · [后](final/text-runtime.log) |
| `node scripts/qa/planar-ui.mjs` | 1 / 1（未完成） | 0 / 163 | [前](before/planar-ui.mjs.log) · [后](final/../after/planar-ui.mjs.log) |
| `node node_modules/typescript/bin/tsc --noEmit -p tsconfig.json` | 0 / — | 0 / — | [前](before/tsc.log) · [后](final/../after/tsc.log) |
| `npm run build` | 0 / — | 0 / — | [前](before/build.log) · [后](final/build.log) |

[基线命令记录](before/commands.json)、[首轮完整验收记录](after/commands.json)、[最终汇总](final/commands.json)。基线两处 Vite 加载超时如实保留，不当作通过；新取色测试在基线尚无文件。新增几何断言运行至旧实现缺少 visibleBox 时失败，见 [geometry-red.log](before/geometry-red.log)；取色缺模块失败见 [color-red.log](before/color-red.log)。

首轮新增截图夹具因浏览器上下文未暴露 quickElementFingerprint 失败，修复夹具后39项全过；旧快速拆件往返按钮断言同步为新名称。生产类型错误已修正，未放宽功能/数值断言。最终构建只保留既有大包体积提示，退出0。

最后一次改动为模式描边的令牌混色，已重跑39项真实组件/截图/更严格对比度断言及完整 npm run build；此前58项主流程、9项TIF、163项布局与纯函数结果按同代码路径/既有日志复用，未重复整套无关验收。最后构建内含 tsc。

测试使用隔离 Chromium 与真实 React/组装/PSD 代码，OCR、LaMa、本机字体和 EyeDropper 使用本地桩。验证了屏幕取色入口及返回值处理，未声称在原生 WebView2 实际屏幕上取色、真实 OCR/LaMa 或 Photoshop GUI 验收；无真实模型调用。

## 截图清单

下表18张最终主截图覆盖头部、颜色控件、④组装和未选可见框；[机器可读清单](screenshots.json)。同目录另有逐步流程、640宽度与导出回归截图。改动前同名截图在 before/contrast-runtime/，不覆盖旧P1–P5a证据。

| 主题/宽度 | 头部+文字颜色 | ④组装 | 双部件可见框 |
|---|---|---|---|
| 云白 1280 | [头部与颜色](final/text-runtime/panel-text-review-light-1280.png) | [④组装](final/text-runtime/panel-assembly-light-1280.png) | [双部件可见框](final/text-runtime/panel-visible-boxes-light-1280.png) |
| 云白 1440 | [头部与颜色](final/text-runtime/panel-text-review-light-1440.png) | [④组装](final/text-runtime/panel-assembly-light-1440.png) | [双部件可见框](final/text-runtime/panel-visible-boxes-light-1440.png) |
| 深空蓝 1280 | [头部与颜色](final/text-runtime/panel-text-review-dark-1280.png) | [④组装](final/text-runtime/panel-assembly-dark-1280.png) | [双部件可见框](final/text-runtime/panel-visible-boxes-dark-1280.png) |
| 深空蓝 1440 | [头部与颜色](final/text-runtime/panel-text-review-dark-1440.png) | [④组装](final/text-runtime/panel-assembly-dark-1440.png) | [双部件可见框](final/text-runtime/panel-visible-boxes-dark-1440.png) |
| 深邃黑 1280 | [头部与颜色](final/text-runtime/panel-text-review-black-1280.png) | [④组装](final/text-runtime/panel-assembly-black-1280.png) | [双部件可见框](final/text-runtime/panel-visible-boxes-black-1280.png) |
| 深邃黑 1440 | [头部与颜色](final/text-runtime/panel-text-review-black-1440.png) | [④组装](final/text-runtime/panel-assembly-black-1440.png) | [双部件可见框](final/text-runtime/panel-visible-boxes-black-1440.png) |
