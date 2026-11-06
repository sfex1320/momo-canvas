# P12x-W10 字体匹配最终修复

使用当前工作区的产品真实字体返回值（1654 项）与用户提供的两套真实 OCR 框，均选择寒蝉龙藏楷书粗体 `ChillLongCangKaiShu_Bold`。最终 9 项指定脚本、tsc、build 全部退出 0。

本轮没有重新运行真实 Python OCR / LaMa 或原生 PDF 检索；真实模式由沙箱外继续复核。dry-run 仅替换 OCR、LaMa、绘画返回和 PDF/桌面边界，不能当作真实引擎验收。

## 输入与可复现环境

- 基线树：`7cfa56725e0e4e94fbe2af7860d8cf02281f3470`；分支：`codex/p12x-fontfinal`。变更以启动前快照计算，避免包含未提交基线和换行差异。
- 产品字体表：`work/build-cache/p12x-fontfinal/fixtures/production-fonts.json`；实际来源 `worker.py fonts`，本次没有回退。SHA256：`3a7ac8c7fc584aabb62d5511eb3519b46192a223f5519be78dc0279e9b4ab448`。
- 图片：`work/build-cache/p12x-fontfinal/fixtures/autumn-poster-crop.png`，407×709；SHA256：`9270893d164add98073dbe8735c994833bb82fee39b3b3b4d14bc37331e7a13b`。OCR 框为给定数据，未重新识别。
- `MOMO_QA_FONTS_FILE` 覆盖字体表路径；文件缺失时记录警告并使用 `queryLocalFonts()`。图片可用 `MOMO_QA_FONT_IMAGE` 覆盖。
- `MOMO_QA_PORT=1450`；TEMP/TMP/TMPDIR 和构建缓存统一在 `work/build-cache/p12x-fontfinal`。`MOMO_QA_NODE_MODULES` 使用任务指定的只读运行时。

## 修改文件

| 文件 | 变更 |
|---|---|
| `src/core/partsFontMatch.ts` | 中文全表首字筛选后逐字覆盖；拼音风格；同簇共同加权距离均值；显示名；有界覆盖缓存与同源 module Worker |
| `src/core/quickElements.ts` | 仅第 319 行改为 `quickElementsBusy(input.id)`，提示「请等待当前任务结束」 |
| `src/modules/canvas/parts/PartSheetTextControls.tsx` | 字体下拉使用干净显示名，value 与保存字段不变 |
| `src/modules/canvas/parts/PartTextControls.tsx` | 同上 |
| `scripts/test-parts-font-match.mjs` | 新覆盖/风格/显示/同簇回归，更新两处过时预期 |
| `scripts/test-parts-font-match-runtime.mjs` | 产品表输入、两套真实框、首扫性能、同源 CSP/minify、取消后恢复与哈希证据 |
| `scripts/p12-text-real-browser.mjs` | 合并后等待 mergeOcrPending 清除且任务释放，120 秒超时失败 |
| `scripts/p12-text-real-e2e.mjs` | 去除合并已知失败豁免，三个场景使用原严格断言，缓存/夹具落点归入本任务 |

保持原文件换行。其他要求运行的回归脚本没有修改；`quickElementFingerprint`、Rust、Python、依赖和 AGENTS.md 均未改。未调用其他 Agent、未发真实付费请求、未启动/重启 MOMO、未写 AppData、未提交或推送。

## 标题结果

| 框集 | 文字 | OCR 框 | 字体 | 字重 | 类别 |
|---|---|---|---|---:|---|
| 原 OCR | 秋日 | `[44,210,142,86]` | `ChillLongCangKaiShu_Bold` | 700 | kai |
| 原 OCR | 限定美好 | `[49,291,297,96]` | `ChillLongCangKaiShu_Bold` | 700 | kai |
| 合并 OCR | 秋日 | `[42,205,146,92]` | `ChillLongCangKaiShu_Bold` | 700 | kai |
| 合并 OCR | 限定美好 | `[55,292,288,63]` | `ChillLongCangKaiShu_Bold` | 700 | kai |

原 OCR 两行属于同簇，采用共同候选的加权距离均值 0.7993，宋体兜底未加权均值 1.0952。原绝对阈值 0.73、相对改善 0.05、拒绝上限 0.9 均未放宽；两行提示均为「与同组文字保持一致，字体候选：ChillLongCangKaiShu（可调整）」。

合并 OCR 框的原始字号比为 92/63≈1.460，大于 1.4，按原规则保留为单行簇；两行各自也选中同款楷书，没有扩大簇阈值或强制替换排名。

[查看 title-preview.png](title-preview.png)。该图使用生产排字路径；仅用纸纹条盖住旧标题以便审阅，不是 LaMa 去字结果，蓝色边框来自原夹具。

### 原 OCR：前五候选

| 文字 | 名次 | postScriptName | 字重 | 类别 | 加权距离 |
|---|---:|---|---:|---|---:|
| 秋日 | 1 | `ChillLongCangKaiShu_Bold` | 700 | kai | 0.8147 |
| 秋日 | 2 | `ChillLongCangKaiShu_Regular` | 400 | kai | 0.8588 |
| 秋日 | 3 | `ZCOOLKuaiLe` | 400 | brush | 0.9573 |
| 秋日 | 4 | `NotoSansCJK-Regular` | 400 | hei | 0.9589 |
| 秋日 | 5 | `SourceHanSansCN-Regular` | 400 | hei | 0.9589 |
| 限定美好 | 1 | `ChillLongCangKaiShu_Bold` | 700 | kai | 0.7839 |
| 限定美好 | 2 | `ChillLongCangKaiShu_Regular` | 400 | kai | 0.7932 |
| 限定美好 | 3 | `SourceHanSerifCN-Bold` | 700 | song | 0.8144 |
| 限定美好 | 4 | `NotoSansSC-Regular` | 400 | hei | 0.8320 |
| 限定美好 | 5 | `NotoSansSChineseRegular` | 400 | hei | 0.8320 |

### 合并 OCR：前五候选

| 文字 | 名次 | postScriptName | 字重 | 类别 | 加权距离 |
|---|---:|---|---:|---|---:|
| 秋日 | 1 | `ChillLongCangKaiShu_Bold` | 700 | kai | 0.8147 |
| 秋日 | 2 | `ChillLongCangKaiShu_Regular` | 400 | kai | 0.8588 |
| 秋日 | 3 | `ZCOOLKuaiLe` | 400 | brush | 0.9573 |
| 秋日 | 4 | `NotoSansCJK-Regular` | 400 | hei | 0.9589 |
| 秋日 | 5 | `SourceHanSansCN-Regular` | 400 | hei | 0.9589 |
| 限定美好 | 1 | `ChillLongCangKaiShu_Bold` | 700 | kai | 0.8172 |
| 限定美好 | 2 | `ChillLongCangKaiShu_Regular` | 400 | kai | 0.8332 |
| 限定美好 | 3 | `NotoSansCJK-Regular` | 400 | hei | 0.8786 |
| 限定美好 | 4 | `SourceHanSansCN-Regular` | 400 | hei | 0.8786 |
| 限定美好 | 5 | `SourceHanSansSC-Regular` | 400 | hei | 0.8786 |

## 混淆矩阵

180 个既有正例全部保留，接受率 180/180。中文 108 个正例全部同类：楷→黑 0、黑→宋 0、宋→非宋 0。拉丁样例按原门禁验证，没有把其全部归类宣称为正确。

| 原稿 / 方向 | song | kai | brush | hei | serif | sans | hand | other |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| song / 横 | 18 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| song / 竖 | 18 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| kai / 横 | 0 | 9 | 0 | 0 | 0 | 0 | 0 | 0 |
| kai / 竖 | 0 | 9 | 0 | 0 | 0 | 0 | 0 | 0 |
| hei / 横 | 0 | 0 | 0 | 27 | 0 | 0 | 0 | 0 |
| hei / 竖 | 0 | 0 | 0 | 27 | 0 | 0 | 0 | 0 |
| serif / 横 | 0 | 0 | 0 | 0 | 9 | 3 | 0 | 6 |
| serif / 竖 | 0 | 0 | 0 | 0 | 9 | 9 | 0 | 0 |
| sans / 横 | 0 | 0 | 0 | 0 | 0 | 15 | 0 | 3 |
| sans / 竖 | 0 | 0 | 0 | 0 | 0 | 18 | 0 | 0 |

注音、符号、图标排除和异常墨迹高度门槛仍通过；`___Pinyin` 只出现在乱码 label 时也必须排除，证明显示名回退没有改变分类/排除输入。缺字、手选字体、恢复忽略行、单行簇、无共同通过候选时的旧回退、旋转/竖排及字号拟合均覆盖。

## 性能与任务边界

- 1654 项首次扫描至第一次距离渲染前：**3.422 秒**；首次两行自动匹配（含选择和拟合）：**7.139 秒**，低于 15 秒。
- PerformanceObserver：0 个 longtask；其报告的最长长任务 0ms，50ms 门槛通过。无条目表示没有观察到长任务，不代表每个短任务耗时为 0。扫描期间事件循环计时器响应 939 次。
- 真实字体的单次原生测量曾阻塞约 300ms，普通分片不能拆开原生调用；改为最多两个同源 module Worker，共用同一探测实现，32 条结果一批。主线程降级继续按 4 项/约 8ms 让出，双通用族字形/度量缓存有上限。没有放开桌面 CSP，也没有新增白名单之外的源文件。
- 测试使用压缩后的模块与 `script-src 'self'` CSP；取消正在扫描的请求后再次匹配成功：`{"aborted":true,"recovered":true,"top":"ChillLongCangKaiShu_Bold"}`。构建产物包含静态字体 Worker。
- OCR 期间直接调用重绘：拦截提示 `请等待当前任务结束`，绘画调用 0；OCR 正常完成并释放任务，之后正常重绘 1 次且状态 `done`。详见 [busy-guard/results.json](busy-guard/results.json)。

缺表回退另测：当前 queryLocalFonts 实际返回 2083 项，记录来源并保持两行字体一致、无长任务；该次与其他回归并行，首配 71.287 秒，**没有达到 15 秒性能门槛**。产品 1654 项主验收已通过；缺表回退的扩展字体表速度仍是剩余限制，未把它写成性能通过。见 [font-table-fallback/results.json](font-table-fallback/results.json)。

## 最终测试

| 命令 | 退出码 | 用时 | 日志 |
|---|---:|---:|---|
| `node scripts/test-parts-font-match.mjs` | 0 | 6.974s | [unit.log](unit.log) |
| `node scripts/test-parts-font-match-runtime.mjs` | 0 | 128.378s | [runtime.log](runtime.log) |
| `node scripts/test-parts-pdf-font-fallback.mjs` | 0 | 0.384s | [pdf.log](pdf.log) |
| `node scripts/test-parts-ocr-auto-runtime.mjs` | 0 | 18.361s | [ocr-auto.log](ocr-auto.log) |
| `node scripts/test-parts-merge-text.mjs` | 0 | 6.770s | [merge.log](merge.log) |
| `node scripts/test-parts-text-sheet-runtime.mjs` | 0 | 25.017s | [text-sheet.log](text-sheet.log) |
| `node scripts/test-parts-text-vector-runtime.mjs` | 0 | 63.510s | [text-vector.log](text-vector.log) |
| `node scripts/test-quick-elements-runtime.mjs` | 0 | 102.614s | [quick-elements.log](quick-elements.log) |
| `node scripts/p12-text-real-e2e.mjs --dry-run` | 0 | 9.379s | [dry-run.log](dry-run.log) |
| `node node_modules/typescript/bin/tsc --noEmit` | 0 | 30.776s | [tsc.log](tsc.log) |
| `npm run build -- --configLoader runner --outDir work/build-cache/p12x-fontfinal/dist` | 0 | 47.319s | [build.log](build.log) |

测试使用 [test-path-hook.mjs](test-path-hook.mjs) 仅将旧脚本硬编码的输出/缓存路径重定向到本任务，断言与输入不变。最终命令、环境、退出码与源码哈希见 [test-results.json](test-results.json)。

dry-run：single=simulated（失败断言 0），merged=simulated（失败断言 0），mixed=simulated（失败断言 0）；browserErrors=0，blockedRequests=0。没有已知失败豁免。真实模式没有在沙箱中执行。

过时断言更新理由：

1. 无 DOM 的单测不能把中文覆盖率等同于字体名字；原中文候选断言改用已有 supports 边界桩明确哪些字体覆盖全文。实际浏览器仍严格逐字验证，保留纯拉丁 Arial 缺中文、SimSun 覆盖等断言。
2. 原「已接受行保持各自字体」预期与本任务的新同簇规则冲突，改为共同距离均值通过时全簇同款；并新增两行均已接受且各自最优不同的场景。各行候选顺序仍逐项断言。

其余门槛未放宽；[unit-before.log](unit-before.log)、[unit-cluster-before.log](unit-cluster-before.log)、[display-scope-before.log](display-scope-before.log)、[busy-guard-before.log](busy-guard-before.log) 保存修复前失败证据。字体性能优化前证据见 [runtime-before.json](runtime-before.json)。

## 审查证据

- [runtime/results.json](runtime/results.json)：完整候选、矩阵、几何、性能、字体来源及哈希。
- [change-manifest.json](change-manifest.json)、[changes.patch](changes.patch)：8 个实际修改文件、原有换行、未改回归文件和第 319 行的范围核验。
- [busy-guard-probe.mjs](busy-guard-probe.mjs)：使用产品实现与隔离 OCR/绘画边界复现互斥和正常恢复。
- [title-preview.png](title-preview.png)：最终同款楷书排字预览。

指定测试没有未通过项。未验证真实 Python OCR/LaMa、原生 PDF 检索和 MOMO 原生宿主界面；缺表回退速度的上述限制保留。
