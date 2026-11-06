# P12x-W11：合并件里被框切断的文字行

本轮由 Codex 本人在当前工作区完成。仅修改允许的七个源/测试文件及本证据目录；不使用外部 Agent，不提交、推送、启动或重启 MOMO，不调用付费模型，不写 AppData。现有文件的 CRLF/LF 均保持。

本次 W11 墨迹断言修正仅涉及 scripts/p12-text-real-browser.mjs、scripts/p12-text-real-e2e.mjs 和本 README；保留现有产品修复。原有 fitPartText 字号不超原位置的检查保持不动。下文原产品修复的九项检查与前后证据继续作为历史记录。

## 根因与修法

旧补行逻辑把与旧框 IoU≥0.3 的完整行直接视为已覆盖，因此跨识别框的旧行仍保留截短几何。下半片的低置信度残缺字形进入 ignored，又被保护蒙版挡住，留下残影。mixed 没有下半片 ignored，结果 OCR 能清净底板，但旧几何让回填文字偏小、偏上。

- 补行仍沿用原有置信度过滤（<0.6 自动忽略，null 沿用可用）。当存在位置覆盖、文案相等或互相包含、面积明显变大时，只更新 confirmedText===rawText 的旧行几何及原始文案。人工改过文案的条目整个对象不变。
- 保留旧 id、字体族/PostScript 字体、字重、样式、颜色、字距、对齐与校对状态；导出已有 fitPartText，按新框与保留字体重新贴合字号/行高/基线/位置，没有第二套拟合实现。
- 仅自动低置信度 ignored 在完整新行内覆盖达到多数时移除。删除误识别新增可选 dismissed:true，合并坐标映射沿用对象展开保留标记；这类行继续保留像素、从蒙版扣除、在复检中受保护，提示词要求保留。
- 无重叠的新行继续自动取色、匹配字体并追加。mergePartTextState 的同步合并主体未改，全 raster 基线字节对照仍由原测试覆盖。quickElementFingerprint 及其输入定义未改。

改动文件：src/core/partsText.ts、partsTextSheet.ts、partsFontMatch.ts、types.ts，scripts/test-parts-merge-text.mjs、p12-text-real-e2e.mjs、p12-text-real-browser.mjs。任务开始的原始内容在 before/source/，逐文件差异在 task.diff（无需暂存或修改真实 Git index）。

## 常量与像素定义

| 常量 | 值 | 判定 |
| --- | --- | --- |
| PART_TEXT_MIN_CONFIDENCE | 0.6 | 沿用原过滤，低于此值自动忽略 |
| MERGED_TEXT_OVERLAP_IOU | 0.3 | 沿用旧位置覆盖条件，含等号 |
| MERGED_TEXT_CONTAINMENT_RATIO | 0.6 | 交集 / 旧框面积，含等号 |
| MERGED_TEXT_EXPAND_AREA_RATIO | 1.15 | 新框面积 / 旧框面积，严格大于 |
| MERGED_IGNORED_COVERAGE_RATIO | 0.6 | 交集 / 自动忽略框面积，含等号 |
| DARK_PIXEL_MAX_LUMINANCE | 128 | 0.2126R + 0.7152G + 0.0722B < 128 |
| DARK_PIXEL_MIN_ALPHA | 128 | Alpha ≥ 128 |
| MAX_REMAINING_DARK_RATIO | 0.10 | 去字后深色占比 / 原图深色占比，严格小于 |
| MIN_TEXT_INK_IOU | 0.70 | 最终每条文字 PNG 墨迹框与原稿实际墨迹框 IoU，含等号 |
| MAX_TEXT_INK_CENTER_OFFSET_RATIO | 0.25 | 两墨迹框中心的欧氏距离 / 原稿墨迹框短边，含等号 |

完整总稿在场景运行前只 OCR 一次，保存到最终 report.json 顶层 sourceOcr，并供三个场景共用；cleanPixels 保存每行前后深色像素数、分母、占比和剩余比。textInk 从最终 rendered PNG 的实际深色、非透明像素测框；目标则在原图 sourceOcr 行框内按相同深色像素定义求紧框，均映射到输出像素坐标。每条记录包含最终墨迹框 ink、原稿墨迹框 sourceInk（target 同值，保留旧字段）、iou 和 centerOffsetRatio。原稿没有深色像素时不回退 OCR 框，记录空目标与空偏移并拒绝通过；不使用 sourceBox 或图层画板冒充墨迹框。

换目标的原因：真实 OCR 框带上下留白，「限定美好」OCR 框为 [49,291,297,96]，原稿实际深色墨迹框为 [62,297,278,78]。旧目标把 OCR 留白算进所需覆盖面积，导致完全正确的真实 single 也失败。这是改正比较对象，不能沿用旧对象的 0.80 门槛来解释新指标。

以已有 work/build-cache/p12x-fontfinal/real-w11/report.json 的最终墨迹框和其原图 fixtures/autumn-poster-crop.png 离线重算 single，结果如下；没有重新调用 OCR、LaMa 或真实模式。校准证据含原图和报告 SHA256，位于 work/build-cache/p12x-fontfinal/w11-ink-target/real-single-offline-calibration.json。

| 真实 single 文字 | 对旧 OCR 框的 IoU | 对原稿墨迹框的 IoU | 中心偏移 / 原稿短边 |
| --- | --- | --- | --- |
| 秋日 | 0.680089 | 0.794254 | 0.029469 |
| 限定美好 | 0.649621 | 0.771814 | 0.061234 |

据真实 single 固定命名常量 0.70 / 0.25，三个场景共用；残字比例门槛 0.10 不变。上一轮 single-calibrated/report.json 是合成夹具，三行 IoU 为 0.965519 / 0.982831 / 0.959451，旧 0.80 门槛据此产生，不能替代真实原稿校准。最初的纯色夹具被前景紧框缩放，初测留在 single-calibration/；夹具补上浅色整幅画框后隔离该干扰，没有修改产品对位逻辑。

## 本次墨迹断言对照

dry-run 在 merged / mixed 中取合并前实际截短几何 [56,292,376,62]，用产品 fitPartText 和 renderText 重放旧文字 PNG，与当前组装的新几何共同走同一墨迹测量和双门槛，不修改当前作业。原稿「限定美好」墨迹框为 [50,291,385,92]。

| dry-run「限定美好」对照（merged / mixed 相同） | 最终墨迹框 | IoU | 中心偏移 / 原稿短边 | 双门槛 |
| --- | --- | --- | --- | --- |
| 截短旧几何 | [116,292,256,62] | 0.448108 | 0.153045 | 拒绝（IoU） |
| 完整新几何 | [51.75,291.25,381.5,91.25] | 0.982831 | 0.001359 | 通过 |
| 新几何额外横移原稿短边的 0.30 | [79.6,292,381,91] | 0.856735 | 0.300049 | 拒绝（中心偏移） |

同时对每条 OCR 行框上下各增加 8px 留白，原稿墨迹目标必须保持不变。该检查在旧算法下三个场景均失败（w11-ink-target/red/report.json，退出 1），改为原稿墨迹紧框后均通过。最终报告的 inkGeometryRegression 保存旧、新和偏移对照，证明 0.70 / 0.25 能拒绝截短或错位结果，并接受完整几何。

本次验证命令全部退出 0：node scripts/p12-text-real-e2e.mjs --dry-run，以及分别对 p12-text-real-e2e.mjs、p12-text-real-browser.mjs、p12-text-real-native.mjs 运行 node --check。端口为 1450；TEMP/TMP/TMPDIR 为 work/build-cache/p12x-fontfinal。dry-run 报告为 work/build-cache/p12x-fontfinal/real-e2e/dry-run/report.json，dryRunHarnessPassed=true、acceptancePassed=false；日志为 work/build-cache/p12x-fontfinal/w11-ink-target/dry-run.log。真实模式仍由沙箱外复跑，离线重算与 dry-run 均不冒充真实模式验收。

## 先失败，再修复

测试桩使用 640×708 画幅，y=354 分为上下件。完整「限定美好」实际墨迹框为 [50,291,385,92]，上片 OCR 返回截断框，下片按输入像素/裁区返回低置信度「い」；合并后返回完整行。OCR 不靠调用次数切换结果，LaMa 仅按产品蒙版填色，产品负责蒙版、合回、复检、字体与导出。修复前后使用同一夹具和门槛。

- before/pixel-regression.log、before/pixel-regression/report.json：旧生产代码整体退出 1；single 通过，merged 两条像素断言失败，mixed 文字占位断言失败。
- before/merge.log：新增行为测试在实际框仍为 [35,50,170,21] 而非完整 [30,48,180,48] 处退出 1。
- after/pixel-regression/report.json：修复后相同三场景 dry-run 退出 0，dryRunHarnessPassed=true。报告保留 acceptancePassed=false，明确不是实际 OCR/LaMa 验收。

下表为「限定美好」实测值；所有行完整数据在 pixel-results.json 与场景 report.json。

| 场景 | 旧深色剩余比 | 旧墨迹 IoU | 新深色剩余比 | 新墨迹 IoU |
| --- | --- | --- | --- | --- |
| single | 0.000000 | 0.982831 | 0.000000 | 0.982831 |
| merged | 0.300134 | 0.442688 | 0.000000 | 0.982831 |
| mixed | 0.000000 | 0.442688 | 0.000000 | 0.982831 |

修复后三场景各行 IoU 都为：秋日 0.965519、限定美好 0.982831、GINKGO AUTUMN 2026 0.959451；每行深色剩余比均为 0。已人工查看 merged 的前后 layers.png，旧稿可见下半原字叠影，新稿完整贴合。

未知 OCR 不再埋在普通警告：最终报告顶层、各场景开头及控制台均有 unknownAfterOcr。旧 merged 的底板被读为「瓜人人人」（0.48），记录在 before/pixel-regression/report.json；修复后为空。

## 验证与边界

上一轮产品修复的指定九项检查全部退出 0。对应命令、退出码、日志及源码 SHA256 在 test-results.json；本次仅修断言目标，未重复执行这套产品全量检查，原始日志完整保留。

| 命令 | 退出码 | 日志 |
| --- | --- | --- |
| node scripts/test-parts-merge-text.mjs | 0 | merge.log |
| node scripts/test-parts-ocr-auto-runtime.mjs | 0 | ocr-auto.log |
| node scripts/test-parts-text-sheet-runtime.mjs | 0 | text-sheet.log |
| node scripts/test-parts-text-vector-runtime.mjs | 0 | text-vector.log |
| node scripts/test-parts-text-groups.mjs | 0 | text-groups.log |
| node scripts/test-parts-font-match.mjs | 0 | font-match.log |
| node scripts/p12-text-real-e2e.mjs --dry-run（仅以 --out 指定证据位置） | 0 | dry-run.log |
| node node_modules/typescript/bin/tsc --noEmit | 0 | tsc.log |
| npm run build -- --configLoader runner --outDir work/build-cache/p12x-fontfinal/dist | 0 | build.log |

合并测试共 37 项检查，覆盖面积边界、包含文案、竖排、人工文案完全不动、ID/字体/颜色/人工属性保持、实际字号与 OCR 字号不同（确实重新贴合）、自动 ignored 清理以及 dismissed 的蒙版/复检/提示词保护。

分组测试首次缺少 PATH 中的 pdftotext（text-groups-initial.log / .json），没有修改断言；找到 Git 已带的 C:/Program Files/Git/mingw64/bin/pdftotext.exe 后，仅在子进程 PATH 增加该目录，复跑通过全部分组、原生 PDF/TIF 与无文字字节对照。没有安装依赖或改系统 PATH。构建有现有大 chunk 提示，不影响退出码。

测试 runner 可直接完整重跑：node docs/qa/parts-workflow-20261104/p12x-mergeline/run-verification.mjs；--only 仅用于生产源码 SHA256 不变时的针对性复验。末轮只有测试断言加严（字号必须确实重新贴合）与环境 PATH 补齐，因此仅重跑 merge / text-groups，不重复已通过且未受影响的检查。

任务前七个文件均与提供的基线树 e7125178533406880d20c3be485c86109bddba01 逐字节一致（忽略换行符），见 scope-results.json。重绘指纹模块、组装、生成入口及产品 Rust/Python 源码的前后 SHA256 不变。所有任务 TEMP/TMP/TMPDIR、Node/npm 缓存和构建产物均在 G 盘当前工作区，测试端口按 MOMO_QA_PORT 传递。cache-hook.mjs 仅把旧测试的缓存位置重定向到本任务缓存，不改产品源码、断言或业务输入。

上一轮请求中的 work/build-cache/p12x-fontfinal/real-final/ 在本工作区不存在；本次校准使用沙箱外已有 real-w11 报告及原图。本次未执行真实 OCR/LaMa，未做原生 GUI/Photoshop 验收；新断言仍待沙箱外复验，不能把 dry-run 或离线重算冒充真实通过。沙箱外命令：

```powershell
$env:MOMO_QA_PORT='1450'
$env:MOMO_QA_NODE_MODULES='C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules'
node scripts/p12-text-real-e2e.mjs --image work/build-cache/p12x-fontfinal/fixtures/autumn-poster-crop.png --out docs/qa/parts-workflow-20261104/p12x-mergeline/real
```

本次以原稿墨迹框校准的双门槛已固定；真实模式若失败需记录差距，不能再因某个场景失败调整门槛。
