# P12x-W6：视觉模型部件识别

状态：8个指定测试脚本、tsc、build 全部退出0，结果见 `test-results.json`。所有模型请求均为桩，无真实收费请求，没有启动或重启 MOMO，没有修改 Rust、Python、structureAnalysis.ts 或 quickElementFingerprint，没有提交或推送。

## 数据流与隐私

用户在原有结构化设置的「部件识别」行明确选择「视觉模型」，然后使用现有 `ModelPicker role="chat"`。未选具体模型时使用默认对话模型；默认/选中模型不支持视觉时显示提示并在请求前拒绝。显式选择的模型已失效时拒绝，不能由公共模型选择器的兼容回退改用其他服务。

原始字节仍走现有资产加载器 → raster backend 解码像素 → `partVision.ts` 将内存像素绘制为最长边 ≤1024、白底 JPEG 副本 → 能力检查/费用预算 → `chatStream` → `parseJsonLoose` → 最多48个合法归一化矩形 → 原尺寸 Uint8 二值掩码 → runner → module Worker → 颜色连通面投票 → 纯几何层序/绘制 → 紧凑候选与 RLE 回放。

源像素与原资产不变；没有通过资产协议 `<img>` 读取像素。完整掩码预算为 n×width×height ≤256MiB，超限中文拒绝并提示缩小图片。取消与错误直接上抛；无重试、换模型、换服务或几何回落。预算使用既有 `budgetGate(estimateCost(...))`；Codex 订阅绕过人民币确认，API 路由遵守预算与确认阈值。

## 提示词

```
只返回 JSON：{"parts":[{"label":"部件名","box":[x,y,w,h]}]}。
坐标全部归一化到 0..1，x/y 为左上角，w/h 为宽高，框不能越界。
最多 48 项。使用用户看得懂的中文名称，例如标题文字、左侧花丛、底板。
背景也单列一项。按完整设计部件分组，不强行拆每片叶子或每根鞋带；
不要臆造被遮挡内容。框完整包住对应部件，可以重叠。
```

代码块和说明文字由 parseJsonLoose 宽容读取；非法框/名称逐项丢弃，全部非法时拒绝。最多保留前48个合法项。

## 来源、投票与回放

`partEngine`/`partVisionModelId` 为可选配置，缺省不注入新键；草稿、执行冻结、候选参数、Worker options 均经过现有白名单保留。视觉候选记录 `modelVersion=vision:<model>`；回放记录每个 `vision-N` 来源和矩形 RLE，恢复不再请求模型。quickElementFingerprint 输入完全不变。

视觉掩码保留模型给出的中文名称，不套用手/鞋词表，不做同类解剖归并、鞋带推断、白色语义材料底形和语义遮挡补全；图层采用几何包含/T接点。小框先投票，大于前景30%的框仅补空，同一类大框也按面积升序，因此底板不会抢走内部小框选票。最终一个颜色连通面归属由选票多数决定，不沿框边描线。

## 几何疑点的实测与修复

原始截图1497×709，固定任务基线 a42e4cb2 的 auto/stacked 路径确实整图只有1件、1061373像素，见 `geometry-baseline.json`。修复仅作用于原本保留背景的不透明几何分块路径：最大贴边区域及同背景色区作为背景，其余前景按连通区成组；直接写像素归属，避免大量整图掩码；背景置底。透明图与 off/cutout 旧路径不改。

叠放时背景的封闭孔由上层前景承托；同场渐变小岛使用与既有叠放相同的 Lab≤4.5 判据省去重复绘制，异色/真正透明孔仍保留。旧渐变10项断言保持原样，包括日字压渐变叠放为2对象与 MAE<1.5；未放宽标准。修正后完整截图几何统计见 `geometry-after.json`。完整截图包含 Photoshop 界面，其几何部件数不代表海报语义质量。

真实 React/runner/Worker 测试从截图原像素裁取海报 (20,110,354,571)，无缩放、无模型生成。桩返回底板、标题文字、左侧花丛、右侧银杏叶、底部田野，结果5件；验证隐藏、改名、保存重开、丢失 Worker 会话后的 RLE 恢复、取消、不支持视觉拒绝、服务失败不新增候选且不回落。三主题截图仅3张：`vision-light.png`、`vision-dark.png`、`vision-black.png`；760px窗口检查无部件来源行横向溢出。

## 局限与验收边界

- 框是选票，不是精确蒙版；一个部件需要多个不连通色面时依赖框覆盖，多数投票可能丢掉少数相交区域。
- 同色相连的不同部件仍难分开；大框无法凭语义把连通面从内部切开。
- 不保证逐根鞋带、细黑线或密集交叠能拆开；视觉路线刻意不使用本地鞋带/解剖先验。
- 模型可能漏检或误命名，需要用户审阅；本轮仅桩验证协议/工程行为，未验证真实模型识别精度。
- 未操作原生桌面或 Photoshop；构建不等于发行包/原生宿主验收。

## 复现

工作区内运行，TEMP/TMP/TMPDIR 指向 `work/build-cache/p12x-vparts`，`MOMO_QA_PORT=1446`，使用已存在的只读 node_modules，不安装依赖。

```
node scripts/test-vector-parts-vision.mjs --probe
node scripts/test-vector-parts-vision.mjs
node scripts/test-vector-parts-vision-runtime.mjs
node scripts/test-vector-parts.mjs
node scripts/test-vector-parts-status.mjs
node scripts/test-vector-parts-ui.mjs
node scripts/test-vector-structured-unit.mjs
node scripts/test-vector-structured-gradient.mjs
node scripts/test-vector-color-merge.mjs
node node_modules/typescript/bin/tsc --noEmit
npm run build -- --configLoader runner --outDir work/build-cache/p12x-vparts/dist
```

结果见 JSON 和同目录 `.log`；旧 UI 脚本的额外截图输出到 G盘缓存，不在证据目录重复保存。单测从本工作区的固定 Git 树读取基线，首次运行不依赖手动基线快照；矩形 RLE 48×1024² 的体积与旧字节对照见单测结果。

## 本任务改动文件

- 新增：src/core/vectorRebuild/structured/partVision.ts。
- 核心：src/core/types.ts；src/core/vectorRebuild/runner.ts、smartConfig.ts、structuredCandidate.ts；structured/parts.ts、pipeline.ts、fallback.ts、drawing.ts、types.ts。
- 界面：src/modules/canvas/VectorRebuildPanel.tsx、VectorPartsStatus.tsx、VectorStructuredControls.tsx（仅来源行）、vectorRebuild.css。
- 测试：scripts/test-vector-parts-vision.mjs、scripts/test-vector-parts-vision-runtime.mjs。
- 文档：docs/vector/DECISIONS.md 与本证据目录。draft.ts 沿用 structuredColorOptions 白名单调用，无需另外修改。

首轮渐变孔洞回归曾失败，记录保留在 first-pass-regressions.json；修复后原10项渐变断言及全体必要检查通过。构建仅有既有大分块提示。没有未通过测试；真实模型识别质量与原生桌面流程未纳入本轮桩验收。
