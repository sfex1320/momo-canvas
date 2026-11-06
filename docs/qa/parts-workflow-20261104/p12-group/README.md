# P12-T3 构件文字分组

基线 `0e45d1dd148cd229e46f64b85ac98194358b9bdd`，工作树 `codex/p12-group`。续跑保留原成果，本人直接实施；未调用其他 agent 或外部编码服务，未提交、推送、启动/重启 MOMO，也未发模型请求。所有新增构建、编译、浏览器和任务缓存均在本工作区 G 盘 `work/build-cache/p12-group`。

## 各格式结论

| 格式 | 分组与文字 | 隐藏规则及验证 |
| --- | --- | --- |
| PSD | 有可用文字缓存的构件成为 `opened:true` 的组，组名为构件名；组内数组底→顶为底板、各条原生文字。无文字构件仍为单层。 | ag-psd 回读组名、顺序、`text` 字段、整组与独立文字隐藏。附隐藏的原总稿参考层。 |
| Photoshop 分层 TIF | 支持真正的组，无需扁平前缀。⑤ `exportParts('tiff') → exportPhotoshopTiff → layeredPsdBytes → extractPsdLayerInfo → layer_export_photoshop_tiff`。 | Rust 的 ImageSourceData 原样写入 PSD Layr 段，包含 `lsct` 组标记和 `TySh` 原生文字；真实 TIFF 解析确认标签 37724 中的 Layr 与浏览器生成段逐字节相同。 |
| PDF | 共用 SVG 原生文字输入，沿用 P5c 的字体核验、子集嵌入与 ToUnicode。PDF 无 Photoshop 式可编辑图层组。 | 实际调用工作区现有 Rust `pdf_bytes_from_svg` 后，`pdftotext -enc UTF-8` 可检索到“秋日主题海报”，隐藏的 AUTUMN 不出现。 |
| SVG | 原生 `<text>`/`<tspan>` 保留，构件外包 `<g data-part-group>`；无文字沿用原结构。 | 隐藏构件和隐藏文字不进入可见稿；竖排、旋转、位图开关继续由旧回归覆盖。 |
| ZIP | 逐件底板 PNG、可见文字 PNG、原高清、总稿、合成图及 JSON；`items[].textConversion.textLayers` 保留原生文字语义与位置，按构件归属。 | 隐藏子层不生成文字 PNG；`texts` 仍保留 OCR 校对资料。无文字不添加组字段或改变清单结构。 |
| 印刷 RGB/CMYK TIF、合成图 | 沿用可见图层压平路径，文字体现在合成像素中。 | 隐藏构件或子层不进入合成图。 |

实际 Rust 验证只把当前工作区函数抽到 G 盘测试壳，离线编译后调用；未修改任何产品 Rust/Python，也未启动原生宿主或写 AppData。样例 `sample.psd/.tif/.pdf/.svg` 与 `sample-layer-info.bin` 在本目录。本轮未在 Photoshop GUI 回开，不能把格式解析当作新的 Photoshop 人工验收。

## ④与画布

- 含文字构件可展开/收起，组行保留眼睛、缩略图、名称与偏差；子层按顶部为最上层显示文字，底板位于文字下方。
- `assembly.hidden` 接受 `itemId::text::textId`；整组隐藏与单条文字隐藏独立，Alt 独显恢复保留此前子层状态。旧稿无需迁移。
- 长按拖动以整个构件为单位，文字跟随；选中文字在④自身绘制归一化高亮框，不修改共用 Overlay。新增文字映射使用 memo，选层时复用。
- “组装到画布”仍生成扁平 image 节点，文字成员紧随底板；隐藏构件/文字不创建。job 仍是⑤导出真源。
- 未修改 `partsText.ts`、`quickElements.ts`、`quickElementRules.ts`、`QuickElementsPanel.tsx` 或 `PosterPlanOverlay.tsx`。字体降级根因属于 T2，本任务从可用文字缓存验证导出，不改变付费结果就绪指纹。

## 测试与证据

新增 `test-parts-text-groups.mjs` 使用字体/桌面 IPC 桩，真实执行文字渲染、组装、PSD 编码/回读、SVG 与 ZIP；PDF/TIF 再运行当前 Rust 函数验证真实文件。无文字 job 在同一浏览器与 `0e45d1d` 源码对照，逐字节比较图层数据、合成 PNG、PSD、SVG、ZIP，并补充真实 PDF/TIF 对照。

新增 `test-parts-layer-groups-runtime.mjs` 使用隔离 Vite + Chromium，覆盖展开收起、子层顺序、独立眼睛、组眼睛恢复、组拖序、选中文字高亮与框位置。事件帧指标是输入事件至 React 提交及强制布局的每显示帧工作时间，排除 vsync 等待，不等同于端到端显示延迟。三主题仅保留 `layers-light.png`、`layers-dark.png`、`layers-black.png`。

完整回归结果见 `regression.json` 和逐项日志。缓存脚本基线已有尾段失败：它用 HEAD 组件寻找已在 P11 移除的 `.qe-text-controls .pop-trigger`，45 秒超时，退出 1；原断言不改。`baseline-cache*.json/.log` 保存完整基线对照。续跑中两次性能测量为 16.7/16.4ms，失败原样保留在 `cache-first-run.log` 与 `cache-isolated-run.log`；`profile-summary.json` 是性能采样诊断，不作为通过结果。

最终核心导出 10 项、④分组交互 9 项均退出 0。④交互共 38 个事件帧，P95 **4.5ms**、最大 7.9ms；缓存回归最新 P95 **15.5ms**，性能门槛通过，随后退出 1 的原因与基线相同（旧文字控件超时）。基线同环境 P95 13.8ms，关键 9 份源码与基线提交一致的证据见 `baseline-provenance.json`。

无文字任务的合成 PNG、PSD、SVG、ZIP、真实 TIF 均逐字节一致。真实 PDF 最终一次原始字节也一致，但更早一次在完全相同 SVG 输入下有 4 字节差异，仅为两个 `/XObject` 资源字典条目交换；见 `pdf-byte-order.json`、`pdf-byte-order-investigation.log`。因此新补强断言仅排序这一无序字典，严格比较其余全部 PDF 字节，同时保留 `pdfRawBytes` 实测值；不承诺现有 PDF 转换器每次输出逐字节确定。未修改 Rust 转换器。

类型/构建与完整测试退出码汇总于 `verification.json`，下列回归表以最终日志为准。

### 最终退出码

| 检查 | 退出码 | 结论 |
| --- | --- | --- |
| `test-parts-text-groups` | 0 | 通过 |
| `test-parts-layer-groups-runtime` | 0 | 通过 |
| `test-parts-assembly-cache-runtime` | 1 | 与基线相同：旧文字控件 45 秒超时 |
| `test-parts-export-nocanvas` | 0 | 通过 |
| `test-parts-export` | 0 | 通过 |
| `test-parts-assemble` | 0 | 通过 |
| `test-parts-svg-text-runtime` | 0 | 通过 |
| `test-parts-text-vector-runtime` | 0 | 通过 |
| `test-photoshop-tiff-runtime` | 0 | 通过 |
| `test-poster-psd` | 0 | 通过 |
| `test-poster-product-psd` | 0 | 通过 |
| `test-parts-text-sheet-runtime` | 0 | 通过 |
| `tsc` | 0 | 通过 |
| `build` | 0 | 通过 |

共 13 项通过，1 项与基线相同的失败，新增失败 0 项。回归汇总脚本因保留缓存项退出 1，不能把其汇总退出码说成通过。构建仅有既有 chunk 大小提示。

## 旧断言调整（仅分组行为）

1. `scripts/test-parts-export.mjs`：五个平层变为四个顶层（绿件底板与文字进入一组）；新增组名/`opened` 检查，再展开回五个像素/文字层，原顺序、坐标和 Alpha 断言保留。
2. `scripts/test-parts-text-vector-runtime.mjs`：读取 PSD 原生文字时从顶层 `find` 改为展开一层构件组后查找；字体、文字内容、变换和位置断言保留。
3. `scripts/test-parts-text-sheet-runtime.mjs`：竖排 PSD 的文字筛选同样展开一层组；横竖方向、内容、PostScript 字体名断言保留。已额外运行本脚本，30 项通过。

`p12-cache-hook.mjs` 仅在测试进程中把旧测试的只读 node_modules 缓存和 P11 缓存重定向到本任务 G 盘目录，不修改产品或断言。`run-p12-group-regression.mjs` 串行执行脚本，逐项记录退出码与日志；测试服务端口 1433，未全局注入 MOMO_QA_URL。

## 复现

PowerShell 在本工作树根目录设置（沿用现有只读 node_modules，不安装依赖）：

```powershell
$env:TEMP="$PWD/work/build-cache/p12-group"
$env:TMP=$env:TEMP
$env:TMPDIR=$env:TEMP
$env:MOMO_QA_PORT='1433'
$env:MOMO_QA_NODE_MODULES='C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules'
$env:MOMO_QA_PYTHON='C:/Users/96311/AppData/Roaming/site.jinpengi.momo/poster/runtime/Scripts/python.exe'
node scripts/test-parts-text-groups.mjs
node scripts/test-parts-layer-groups-runtime.mjs
node scripts/run-p12-group-regression.mjs
node node_modules/typescript/bin/tsc --noEmit
npm run build -- --configLoader runner
```
