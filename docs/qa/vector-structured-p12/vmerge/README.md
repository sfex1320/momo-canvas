# P12-T5：颜色与框选合并

## 合并语义

复用 `plan.structureCorrections`，新增 `paletteMerge` 与 `regionMerge`，可保存、JSON 回开、删除。主色阶段只增加一次 `applyColorMerges` 调用及 import，重绘仍走原管线。原图字节、已付费拆件指纹均不修改。

- 全局合并按校对顺序，把来源色的标签及覆盖率并到目标色。目标条目的额外元数据原样保留：纯色目标不会继承来源渐变，渐变目标保留自身渐变。
- 区域按四连通块计算。默认要求整块像素包围框完全落在选框内；“相交”按实际像素相交纳入整块，凹形空洞不会误命中。不裁开色块；相交模式可能影响框外的大块背景。
- 未指定区域目标时，按入选块在框内的像素面积求最大颜色，同面积按色板顺序。指定目标可选择当前色板中的任意颜色。
- 框内选中像素的覆盖率统一并到目标色，保留总 Alpha；框外未入选块保持不变。没有合并校对时直接返回原对象，逐字节不变。最后重编号、重算像素数和占比；低于标签阈值但仍有 Alpha 覆盖率的条目保留。
- 整条校对链执行完成后才压缩色板，后续记录可继续引用原始 hex；非法 hex、越界、非布尔 partial、缺失目标会报错。
- 相近色使用 CIE76 Lab 单链聚类（0–40，默认10），包括传递关系，合到每组像素数最多的条目；预览数字实时更新。

## 界面与缓存

颜色区位于部件图层之前。单击、Ctrl/⌘ 切换、Shift 连选；选色自动切到矢量视图并描边标示。目标下拉使用带色块图标的 PopSelect；带 gradient 的色板显示渐变。说明使用 InfoTip。

框选复用 `VectorCorrectionStage`，松手显示色数、块数及逐色块数，确认后生成区域校对并自动完整重新生成。合并记录位于原校对列表；删除后点击“按校对重新生成”恢复。新旧候选保留，不覆盖原图。

色板/框选预览通过安全字节图片入口重放相同主色与去噪算法；仅原图或已生成候选的校对改变时重算，不把标签数组写入持久化草稿。所有颜色合并入口调用原 `runAll(false)` 完整 Worker 重建，不走 `refitParts`。待生效校对会禁用部件局部拟合；`onRefit` 再次检查当前校对，拒绝旧主色缓存。`refit.ts` 未改。

`VectorRebuildPanel.tsx` 仅改校对接线：高亮状态、传原图地址与高亮回调、舞台 colors、自动保存并完整重建、待生效校对的局部拟合保护。结构化设置区未改。T4 的 raster/render/svgObjects/svgAudit 均未改。

## 实测对比

输入为指定截图左侧 `[0,0,407,709]`，浏览器原尺寸裁剪，不缩放。未调用模型。

| 指标 | 合并前 | 合并后 |
| --- | ---: | ---: |
| 主色 | 3 | 2 |
| 可见 SVG 路径对象（含背景） | 193 | 68 |
| 部件 | 3 | 2 |
| 锚点 | 7174 | 3906 |

该图在 ΔE=40 时显示 `3 色 → 3 色`，没有自动相近组，因此实图统计使用用户明确多选两色再合并到占比最大色；不宣称自动阈值在此图识别出了相近色，也不把对象减少当作视觉保真通过。自动相近色预览/合并用离线四色图验证 `4 色 → 3 色`。完整前后候选见 `real-before.json`、`real-after.json`；数字和交互断言见 `runtime-result.json`。三主题各一张：light/dark/black.png。

## 测试结果

- `node scripts/test-vector-color-merge.mjs`：9/9，通过重映射、占比、Alpha、区域包含/相交、凹形空洞、框内面积目标、序列化、校验、渐变目标、Lab 单链、手势与无校对不变。`core-edge-red.log` 是修复框内目标像素残留旧覆盖率之前的预期失败证据；最终结果为 `core.log`。
- `node scripts/test-vector-color-merge-runtime.mjs`：使用隔离 Vite 1435 与 Chromium，真实面板/runner/Worker，全部模型请求为零；多选/目标色/滑块/框选/完整重建/删除恢复/回开/三主题。最终日志为 `runtime.log`。
- `tsc --noEmit` 与 `npm run build -- --configLoader runner --outDir work/build-cache/p12-vmerge/dist`：最终日志见 tsc.log/build.log。
- `node scripts/test-vector-structured-unit.mjs`：36/36。
- `test-vector-structured-corrections.mjs`：9/9，当前与基线退出0。
- `test-vector-structured-i3b.mjs`：当前与基线退出0。
- parity、automatic、qa/i3b、qa/m1、qa/m2、qa/worker 六个脚本：本工作区与 `0e45d1d` 基线均退出1，同因缺少未入库 `转矢量测试/画板 1.png`；并非通过或质量验收。具体命令、退出码和错误见 `regressions.json` 及 `current-*`/`baseline-*` 日志。基线仅从本工作区 Git 对象导出到本工作区 G 盘缓存，无其他项目源码访问。

旧断言没有修改或放宽。新增测试自身的坐标和色板索引断言已按明确的像素/重编号语义修正；不影响旧回归。

所有构建、浏览器 profile、依赖预构建和任务临时文件都位于 G 盘本工作区。未安装依赖、未写 AppData、未启动/重启 MOMO、未修改 Rust/Python，未提交或推送。
