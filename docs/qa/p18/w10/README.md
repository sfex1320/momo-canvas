# P18-W10：结构化矢量里的文字换成真字体

2026-11-09，基线 `9410a9e`。Codex 本人在本工作区实施，无子 Agent、外部编码服务、真实付费请求、依赖安装、Rust 修改、MOMO 启停、提交或推送。构建与任务临时目录为 `work/build-cache/p18-w10/`。

## 实现与接线

旧 `VectorTextPlan` 是已下线的图文重建协议：草稿执行计划禁用它，参考重绘拒绝它，结构化路线原先没有使用它。本次增加独立的结构化文字草稿，保留旧协议。

结构化参数区新增「文字：描摹 / 换成真字体」。首次启用自动 OCR，复用拆件过滤、字体/字重匹配、取色、去字蒙版与 LaMa；默认勾选有效行，支持逐行取消、全选、重新识别和取消。浏览器/OCR/字体环境不可用时灰显并解释；LaMa 单独不可用或运行失败时，只在授权蒙版内背景填充，状态写明实际方式及原因。未选/忽略行保留原像素。LaMa 失败不自动重试，也不占用成功缓存，下次手动重建可重新尝试。

文字 SVG 作为顶层 `text/tspan` 输出，保留本机 family/PostScript 名、通用回退、字重、颜色、字号、基线、旋转及中文竖排。候选保存、重开、部件拟合恢复、优化前后切换、PNG 与面板预览保留文字。结构化 PDF 菜单复用现有 `parts_vector_pdf`、`allowLiveText` 与本机字体检查；未改 Rust。

去字底板进入原主色/结构/几何管线，授权文字像素同时从检测掩码清除，避免再次描字。主色键读取实际去字像素，部件键读取实际清理后掩码，文字样式/状态只进入输出键；字体与颜色变化且实际蒙版不变时复用图形阶段。描摹没有新增数据，缺省/显式 trace 的结果和键保持原样。

**守门**：逐对象、可见块、核心黑色、回源及重新拟合质量只比较去字图形底板，全部完成后再叠加文字。文字不参加这些图形像素门槛；未宣称字形墨迹匹配通过，结果里提示复核字形与位置。没有修改结构优化或几何算法，没有修改原 1386 行 InfoTip 字符串。

## 验证结果

完整机器汇总见 [summary.json](summary.json)。只跑相关测试和打包预检，没有运行整套产品回归、真实 OCR/Python、GPU 或 ComfyUI。

| 命令/范围 | 退出码 | 实际结果 |
| --- | ---: | --- |
| `node scripts/test-vector-structured-text.mjs` | 0 | 12/12，转换/旋转/竖排/字号/颜色/字重/转义、授权蒙版、缓存、热冷一致、refit、检测字像素清理 |
| `node scripts/test-vector-structured-text-browser.mjs` | 0 | 秋日/启航固定 OCR，真实 React/Worker，去字保护、真文字、PDF 桥接、三主题/窄屏/灰显 |
| `node scripts/test-vector-structured-text-parity.mjs` | 0 | 秋日/启航 × 挖空/叠放，共 4 组；SVG/plan/parts/metrics 与只读 `9410a9e` 逐字节一致 |
| `node scripts/test-vector-structured-text-fallback-cache.mjs` | 0 | 两次手动运行各尝试一次 LaMa，失败补底不污染成功缓存，无自动重试 |
| 原有 structured/text 相关 18 条命令 | 16 条为 0，2 条为 1 | 明细见 [regression-results.json](regression-results.json)；两项缺历史夹具，见下 |
| core/lifecycle/ui-actions/reference/structure-analysis 五个原隔离测试 | 全部 0 | [boundary-runtime.json](boundary-runtime.json)，仅补新可选宿主边界桩，原断言不变 |
| `node scripts/test-vector-svg-master-import.mjs` | 0 | 几何/孔洞/变换/样式/SHA 及 39 个拒绝控制；只重定向临时目录与端口 |
| `node scripts/test-vector-svg-audit.mjs` | 1 | 4/5；缺 11 个历史 SVG，见下 |
| `node scripts/run-p13-integ.mjs --bundle-check` | 0 | 160 passed / 0 failed / 20 unsupported / 11 partial；约 341 秒，只是打包预检 |
| TypeScript `--noEmit`（本地同版 tsc） | 0 | [final-tsc.json](final-tsc.json) |
| `npm run build -- --configLoader runner --outDir work/build-cache/p18-w10/dist` | 0 | Vite 17.68 秒；有既有大 chunk 提示 |
| `node scripts/p18-vector-text-real.mjs --help` | 0 | 仅帮助入口；真实执行未做 |
| `git diff --check` | 0 | 无空白错误；保留原文件各行换行符 |

最终打包证据为 [verify-final/exit.json](verify-final/exit.json) 与 [预检明细](verify-final/bundle-check/summary.json)。`validation-results.json`、根 `bundle-check/`、`final-validation/` 与 `browser-failure.png` 保留早期设置/桩缺导出记录，已被最终结果取代。五个旧测试只补新宿主桩，未放宽断言。部分旧脚本硬编码的输出在 G 盘缓存适配副本中重定向，QA 端口限定 1722–1727，断言保持一致。

三个未通过的旧测试均没有补造或降低断言：

- `test-vector-structured-parity.mjs`：缺 `docs/qa/svg-structure-20261103/semantic-baseline.json`。
- `test-vector-svg-structure.mjs`：7/8，缺该目录的 `duck-192-cpu-before.png`。
- `test-vector-svg-audit.mjs`：4/5，该目录预期 11 个历史 SVG 实际为 0 个。

## 固定夹具与视觉结果

固定 OCR 来源为本工作区的历史拆件报告，不调用真实 OCR/LaMa。秋日使用 `parts-fixtures/autumn-poster-crop.png`（407×709），2 行「秋日」「限定美好」。启航从 `parts-fixtures/real-20261106/assets/blob-68007130e305.png` 按历史 OCR 的启航文字件裁片生成 1024×463 的有字图片，2 行「启航新征程」「携手并进温情相伴」；没有使用原本已去字的同名阶段缓存夹具。

| 固定夹具 | 描摹锚点 → 真字体锚点 | 记录耗时 ms（描摹 → 真字体） | 目视结果 |
| --- | ---: | ---: | --- |
| 秋日 | 11895 → 11130 | 203597 → 220644 | 文字为可编辑元素，补底未见轴向条纹；字体与原艺术字不等同 |
| 启航 | 4204 → 526 | 23369 → 33542 | 文字清楚，但复杂渐变上有明显浅色补底块，背景保真未通过 |

这些为同轮并行测试中的原始记录，不能当作稳定性能基准。全部使用**背景填充**，不是 LaMa 效果。固定浏览器报告 [structured-text-browser.json](structured-text-browser.json)，原 SVG 与 PNG 保留在 `work/build-cache/p18-w10/browser-test/{autumn,qihang}-{trace,font}.{svg,png}`。

- [秋日前后](autumn-compare.png)、[启航前后](qihang-compare.png)。
- 参数区：[云白](settings-light.png)、[深空蓝](settings-dark.png)、[深邃黑](settings-black.png)、[窄窗口](settings-narrow.png)。
- 结果区：[云白](panel-light.png)、[深空蓝](panel-dark.png)、[深邃黑](panel-black.png)、[窄窗口](panel-narrow.png)。
- [浏览器灰显](browser-disabled.png)；`controls-*.png` 为独立控件补充截图。

## 待沙箱外/主仓验证

真实 OCR/LaMa 脚本已提供：在项目根目录设置 `MOMO_POSTER_PYTHON`、`MOMO_POSTER_MODELS` 后运行 `node scripts/p18-vector-text-real.mjs`。默认端口 1722，仅本地模型，输出限制在工作区，包含 SVG、完整文字回渲 PNG、文字草稿、worker 日志和报告。LaMa 未实际成功会返回失败并保留真实回退产物，不请求付费模型、不安装依赖、不自动重试。也兼容 `MOMO_QA_PYTHON`。

还需在真实桌面导出 PDF 并检查可检索、字体嵌入与可编辑性；本次只检查现有原生链路及 `allowLiveText` 桥接参数，没有把桥接桩当成原生 PDF 通过。补齐前述历史 QA 夹具后补跑三个阻塞测试。背景填充在复杂渐变上仅为近似补底，真实 LaMa 效果与字体墨迹精度仍待验收。

## 改动文件

- `scripts/test-vector-rebuild-core.mjs`
- `scripts/test-vector-rebuild-lifecycle.mjs`
- `scripts/test-vector-rebuild-ui-actions.mjs`
- `scripts/test-vector-reference.mjs`
- `scripts/test-vector-structure-analysis.mjs`
- `src/core/partsText.ts`
- `src/core/partsTextColor.ts`
- `src/core/vectorRebuild/draft.ts`
- `src/core/vectorRebuild/runner.ts`
- `src/core/vectorRebuild/smartConfig.ts`
- `src/core/vectorRebuild/structured/README.md`
- `src/core/vectorRebuild/structured/pipeline.ts`
- `src/core/vectorRebuild/structured/refit.ts`
- `src/core/vectorRebuild/structured/stageCache.ts`
- `src/core/vectorRebuild/structured/types.ts`
- `src/core/vectorRebuild/structuredCandidate.ts`
- `src/core/vectorRebuild/structuredRender.ts`
- `src/modules/canvas/VectorRebuildPanel.tsx`
- `src/modules/canvas/VectorStructuredControls.tsx`
- `docs/使用说明/结构化矢量真字体.md`
- `scripts/fixtures/p18-vector-text-trace.json`
- `scripts/p18-vector-text-real.mjs`
- `scripts/qa/p18-vector-text-fixtures.mjs`
- `scripts/qa/p18-vector-text-harness.mjs`
- `scripts/test-vector-structured-text-browser.mjs`
- `scripts/test-vector-structured-text-fallback-cache.mjs`
- `scripts/test-vector-structured-text-parity.mjs`
- `scripts/test-vector-structured-text.mjs`
- `src/core/vectorRebuild/structured/text.ts`
- `src/core/vectorRebuild/structuredText.ts`
- `src/core/vectorRebuild/structuredTextExport.ts`
- `src/modules/canvas/VectorStructuredText.tsx`

拆件模块只有两个既有函数新增导出，行为未改；所有源码变更均在允许范围。原换行与受保护提示核验见 line-ending-review.json。QA 目录约 9 MB，低于 20 MB。
