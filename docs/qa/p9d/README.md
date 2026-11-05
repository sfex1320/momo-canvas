# P9d 验收报告

本轮在主仓直接完成；未委派、未提交或推送、未运行 Rust、未启动/强杀/重启 MOMO。测试为隔离 Chromium、真实 React 组件、本地确定性图案和浏览器短视频，不调用模型，不接触用户原生业务存储。构建与临时文件在 G 盘。界面检查是浏览器组件验收，未冒称原生桌面 GUI 验收。

## 修改文件

| 文件 | 改动 |
|---|---|
| src/App.tsx | 仅 Lightbox 抽出缩放状态、舞台和工具条；保存、复制、菜单、视频及对比模式保留。 |
| src/ui/useZoomPan.ts（新） | 共用原 Lightbox 的 0.5–10 倍、滚轮/拖动/双击/按钮/0 复位与夹边；换图在绘制前复位，输入框及可编辑文字不拦截。 |
| src/ui/ZoomPanImage.tsx（新） | 原图舞台、百分比与工具条；通用 .lb-stage / .lb-zoom，在单独挂载资产库时也加载样式。 |
| src/modules/assets/AssetLibrary.tsx、assets.css | 图片和矢量缩放、右下工具条；组状态保留、组内循环；预览控件适配主题令牌。 |
| src/modules/shell/shell.css | 仅整理 Lightbox 共用舞台/工具条样式。 |
| src/modules/canvas/nodes/ResultThumbStrip.tsx（新） | 统一限宽结果条、+N ▾ 和 PopLayer 全部结果网格。 |
| src/modules/canvas/nodes/ImageGenNode.tsx、VideoGenNode.tsx、ComfyNode.tsx | 共用结果条，使用同一 mediaNodeWidth；视频选择同步 resultUrl，Comfy 保留原结果索引。对比按钮先设置当前图再设置列表，兼容 Lightbox 的已有单图入口。 |
| src/modules/canvas/canvas.css | 只改 .media-thumbs 相关段落；结果条绝对定位，网格 Portal，不改节点或主图尺寸。 |
| AGENTS.md | 顶部新增 2026-11-05 P9d 一行。 |
| scripts/test-asset-preview-runtime.mjs、test-result-strip-runtime.mjs（新） | 真实事件和状态断言，三主题两宽度截图；Lightbox 原实现及提取后均跑同一行为用例。 |
| scripts/qa/p9d.html、p9d.tsx（新） | 真实组件隔离夹具，不初始化 App。 |
| scripts/qa/run-p9d-regressions.mjs、p9d-contact-sheets.mjs、report-p9d.mjs（新） | 前后命令记录、截图清单与汇总。 |
| scripts/qa/asset-clipboard-review.mjs、scripts/test-agent-conversation-ui.mjs | 仅增加证据目录环境变量；原默认目录保留。 |
| scripts/test-comfy-node-display.mjs | 原图标替身补齐 PopLayer 所需 IcCheck / IcChevronD 导出；所有断言不变。 |
| docs/qa/p9d/ | 本轮源码前像、差异、日志、结果、截图与报告。 |

## 共享接口

```ts
useZoomPan({resetKey: string | null, enabled?: boolean, keyboard?: "zoom" | "reset"})
→ {scale, tx, ty, zoomed, stageRef, imgRef, fit, zoomBy, onWheel,
   onPointerDown, onPointerMove, onPointerUp, onDoubleClick}

ZoomPanImage({src, alt?, zoom, imageClassName?, className?,
              onImageClick?, onContextMenu?, toolbarExtra?})
```

resetKey 使用资产 id + URL 或 Lightbox src；enabled 控制键盘监听。资产支持 + / - / 0；Lightbox 沿用数字 0。复用原倍率公式和步长 1.2；资产与 Lightbox 预览均用原图，节点大图和结果图片格仍用 Thumb。

## 组预览状态流

组卡点击 → focusedGroupId 保持 → 成员点击只设置 previewIdx → 关闭/删除预览只清 previewIdx → 回到同一展开组。Esc 依次关闭菜单、预览、组、资产库。成员导航取当前组成员的 groupMemberOrder 排序；末尾与开头循环；组外预览保持原有边界。删除后仅剩一件时，沿用既有 focusedGroup 无效清理而自动收起。未改资产结构或其他整理行为。

## 结果条容量

逻辑宽度 W 来自与 NodeShell 相同的 mediaNodeWidth；左右外边距各 8px，容器内边距各 4px，单格 40px、间距 4px。总格数 S = max(1, floor((W − 16 − 8 + 4) / 44))。图片保留一格对比按钮；放不下时再保留一格 +N，N 为未显示的有效结果数。

| 节点宽度 | 总格数 | 图片直接显示/12张 | 视频直接显示/12段 |
|---|---:|---|---|
| 230 | 4 | 2 +「+10」+ 对比 | 3 +「+9」 |
| 330/340 | 7 | 5 +「+7」+ 对比 | 6 +「+6」 |
| 467/470 | 10 | 8 +「+4」+ 对比 | 9 +「+3」 |

4 张在中/宽节点全部直接可见，窄图片节点显示 2 张 +「+2」+ 对比，窄视频节点直接显示 4 段。网格显示全部有效结果、当前项高亮；点选写原数组 picked，Esc/外部点击关闭。沿用 PopLayer 的 Portal、动态层级和栈顶 Esc。另在画布缩放至 0.6 后验证逻辑容量不变，网格打开前后节点尺寸不变。

## 命令前后结果

单元格格式为「退出码 · 通过数/用例数」。无结构化用例计数的纯脚本按其输出的通过组计数；tsc/build 各算 1 个检查。对话脚本打包失败时，运行时用例未执行。

| 命令 | 修改前 | 修改后 |
|---|---|---|
| `node scripts/qa/planar-ui.mjs` | 1 · 1/1；热身复测 0 · 163/163 | 0 · 163/163 |
| `node scripts/qa/ux-audit.mjs` | 0 · 702/702 | 0 · 702/702 |
| `node scripts/qa/asset-comfy-layout.mjs` | 0 · 36/36 | 0 · 36/36 |
| `node scripts/qa/asset-clipboard-review.mjs` | 0 · 23/23 | 0 · 23/23 |
| `node scripts/qa/canvas-hotkeys.mjs` | 1 · 203/206 | 1 · 203/206 |
| `node scripts/test-comfy-node-display.mjs` | 0 · 1/1（脚本通过组） | 0 · 1/1（脚本通过组） |
| `node scripts/test-hotkeys.mjs` | 0 · 2/2（输出通过组） | 0 · 2/2（输出通过组） |
| `node scripts/test-agent-conversation-ui.mjs` | 1 · 0/0（打包失败，运行时用例未执行） | 1 · 0/0（打包失败，运行时用例未执行） |
| `node node_modules/typescript/bin/tsc --noEmit -p tsconfig.json` | 0 · 1/1（类型检查） | 0 · 1/1（类型检查） |
| `npm run build` | 0 · 1/1（构建检查） | 0 · 1/1（构建检查） |
| `node scripts/test-asset-preview-runtime.mjs` | 1 · 2/6 | 0 · 6/6 |
| `node scripts/test-result-strip-runtime.mjs` | 1 · 1/21 | 0 · 21/21 |

planar-ui 首次冷启动 10 秒等待耗尽并产生 route.fetch 退出错误，已保留 before/planar-ui.log；模块热身后修改前复测退出 0、163/163，修改后同样 163/163。首次失败未改作通过。两轮均执行完整 ux-audit，702 个主题/宽度/状态组合，严格断言开启。

原有失败边界：canvas-hotkeys 的 3 项均等待旧 aria-label「关闭元素拆解」超时，与本轮修改前一致；agent-conversation-ui 的 esbuild 缺少 .md?raw loader，在运行时用例之前打包失败，前后相同。未修改这些断言或越出白名单修无关生产模块。首次 Comfy 展示检查因既有图标替身缺两个 PopLayer 导出而不能打包，补齐替身 API 后原断言通过；生产交互仍由新增真实组件测试验证。

命令原始日志和退出码：before/commands.json、after/commands.json；汇总见 [command-comparison.json](command-comparison.json)。新增资产测试修改前 2/6（包含通过的 Lightbox 回归与无页面异常），修改后 6/6；结果条修改前 1/21（无页面异常），修改后 21/21。中间失败和修复回执保留在 iterations/r1/，未放宽断言。最终审查另外用重复图片复现过 Comfy 高亮错误（iterations/comfy-duplicate-red/），改为优先实际 picked 索引后，在同一完整 21 项测试中通过；修改后类型检查与构建在该修复之后执行，未机械重跑已通过且使用唯一结果的整轮视觉审计。

## 截图清单

共 30 张：5 种状态 × 云白/深空蓝/深邃黑 × 1280/1440，均高 900。包括放大 300%、组展开、组内预览、缩略条溢出和展开网格；逐张尺寸核对通过。5 张 [联系表](contact-sheets/) 已视觉复核。组内预览的展开组位于全屏预览之下，状态同时由运行时 DOM 和关闭后返回组断言验证。

| 原始截图 | 尺寸 |
|---|---|
| [asset-runtime/asset-zoom-light-1280.png](asset-runtime/asset-zoom-light-1280.png) | 1280×900 |
| [asset-runtime/asset-zoom-dark-1280.png](asset-runtime/asset-zoom-dark-1280.png) | 1280×900 |
| [asset-runtime/asset-zoom-black-1280.png](asset-runtime/asset-zoom-black-1280.png) | 1280×900 |
| [asset-runtime/asset-zoom-light-1440.png](asset-runtime/asset-zoom-light-1440.png) | 1440×900 |
| [asset-runtime/asset-zoom-dark-1440.png](asset-runtime/asset-zoom-dark-1440.png) | 1440×900 |
| [asset-runtime/asset-zoom-black-1440.png](asset-runtime/asset-zoom-black-1440.png) | 1440×900 |
| [asset-runtime/asset-group-light-1280.png](asset-runtime/asset-group-light-1280.png) | 1280×900 |
| [asset-runtime/asset-group-dark-1280.png](asset-runtime/asset-group-dark-1280.png) | 1280×900 |
| [asset-runtime/asset-group-black-1280.png](asset-runtime/asset-group-black-1280.png) | 1280×900 |
| [asset-runtime/asset-group-light-1440.png](asset-runtime/asset-group-light-1440.png) | 1440×900 |
| [asset-runtime/asset-group-dark-1440.png](asset-runtime/asset-group-dark-1440.png) | 1440×900 |
| [asset-runtime/asset-group-black-1440.png](asset-runtime/asset-group-black-1440.png) | 1440×900 |
| [asset-runtime/asset-group-preview-light-1280.png](asset-runtime/asset-group-preview-light-1280.png) | 1280×900 |
| [asset-runtime/asset-group-preview-dark-1280.png](asset-runtime/asset-group-preview-dark-1280.png) | 1280×900 |
| [asset-runtime/asset-group-preview-black-1280.png](asset-runtime/asset-group-preview-black-1280.png) | 1280×900 |
| [asset-runtime/asset-group-preview-light-1440.png](asset-runtime/asset-group-preview-light-1440.png) | 1440×900 |
| [asset-runtime/asset-group-preview-dark-1440.png](asset-runtime/asset-group-preview-dark-1440.png) | 1440×900 |
| [asset-runtime/asset-group-preview-black-1440.png](asset-runtime/asset-group-preview-black-1440.png) | 1440×900 |
| [result-runtime/strip-overflow-light-1280.png](result-runtime/strip-overflow-light-1280.png) | 1280×900 |
| [result-runtime/strip-overflow-dark-1280.png](result-runtime/strip-overflow-dark-1280.png) | 1280×900 |
| [result-runtime/strip-overflow-black-1280.png](result-runtime/strip-overflow-black-1280.png) | 1280×900 |
| [result-runtime/strip-overflow-light-1440.png](result-runtime/strip-overflow-light-1440.png) | 1440×900 |
| [result-runtime/strip-overflow-dark-1440.png](result-runtime/strip-overflow-dark-1440.png) | 1440×900 |
| [result-runtime/strip-overflow-black-1440.png](result-runtime/strip-overflow-black-1440.png) | 1440×900 |
| [result-runtime/strip-grid-light-1280.png](result-runtime/strip-grid-light-1280.png) | 1280×900 |
| [result-runtime/strip-grid-dark-1280.png](result-runtime/strip-grid-dark-1280.png) | 1280×900 |
| [result-runtime/strip-grid-black-1280.png](result-runtime/strip-grid-black-1280.png) | 1280×900 |
| [result-runtime/strip-grid-light-1440.png](result-runtime/strip-grid-light-1440.png) | 1440×900 |
| [result-runtime/strip-grid-dark-1440.png](result-runtime/strip-grid-dark-1440.png) | 1440×900 |
| [result-runtime/strip-grid-black-1440.png](result-runtime/strip-grid-black-1440.png) | 1440×900 |

## 独立审查

[changes.patch](changes.patch) 相对本轮 before/source，而非相对包含他人改动的 HEAD；保留所有已有修改。范围核对 [scope-review.json](scope-review.json) 3/3：AGENTS.md 除首行外完全一致，App.tsx 的 Lightbox 之后字节一致，canvas.css 的缩略条段落外字节一致。实际阅读所有本轮差异和 30 张截图，无未解决的 P9d 实质问题。没有新增依赖或 Zustand 新引用 selector。

> 2026-11-04 清理（用户授权）：删除 before/after 的 ux-audit 截图 1404 张（约 170MB）与误放的 work/tmp/node-compile-cache；保留 ux-audit 结果 JSON，702/702 结论不变。
