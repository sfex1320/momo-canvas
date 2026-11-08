# P16-T 拆件文字区域与模糊守门

本工作区直接实施，不派发、不启动 MOMO、不发真实模型请求。基线 `7d4734e`；`.cargo/config.toml` 为既有本地设置，不修改。

## 实施与验收计划

- [x] 图1原始裁片、图2半透明标注；保护 ignored/dismissed，更新提示词。
- [x] 小面积残字 LaMa，大面积或模糊候选最多一次同模型局部去字；预算、记账、蒙版内合成、失败保留候选。
- [x] 实图与合成对照校准模糊指标，阻止自动采用，提供模型去字和保留文字入口。
- [x] 相关离线回归、构建、三主题和窄窗口截图，记录结果及待沙箱外补跑项。

`p16-common.md` 未发现单独文件，执行任务消息中附带的第16轮通用约定。缓存和临时目录：`work/build-cache/p16-t`，QA端口1670。

## 改动与边界

`partsText.ts` 的重绘参考不再调用 LaMa，也没有中值色抹底分支；原像素裁片配同尺寸红色半透明标注。黑白 RGB 文字蒙版先转成透明底 Alpha 蒙版，再复用 `maskCanvas.ts` 的标注、OpenAI 蒙版和合成函数。未改 `nodeEdit.ts` 或局部重绘原有行为。标注定位失败时在付费请求前停止，避免无区域约束地删除文字。

残字蒙版使用本轮 OCR 的真实命中位置；没有真实命中时，手动处理沿用已有文字映射。忽略和删除误识别的文字始终最后从并集中扣除；兼顾整件坐标和可见内容映射位置。全为受保护文字时直接保留原图，不空跑 LaMa。

`partsTextRepair.ts` 接入质量检测和额外模型请求。整件重绘不传原生 mask；额外局部去字才按协议分流。复用 `editComposePlan` 的 1.5% 比例限制和 `composeInpaint` 的蒙版内羽化。额外请求固定本次 ModelCard，独立预算闸、确认阈值和用量记录；同一结果不会自动提交第二次。手动重试可累加额外次数。模型配置键保存为「服务商::模型」，避免把服务商 id 当作完整模型选择；失效时不回落默认模型。

模型失败或质量不合格时，保留已有 LaMa 候选；大面积直接走模型但失败时尝试生成一个免费候选。候选未自动采用，原高清件和原模型素材保留。只有明确点击「采用去字候选」才可手动覆盖守门。只做旧件本地 OCR 时不自动调用计费模型，大面积免费候选只供审阅。

状态保存在拆件结果可选字段 `textRemoval`，不改变重绘指纹、设置结构或旧数据迁移。文字面板的既有灰字旁显示方式，说明浮层显示模糊指标、计费次数和退回原因，并提供「用模型局部去字」「保留原文字」。后者同时关闭原生文字回填，避免文字重复。重绘确认区说明可能额外计费。ComfyUI 本地模板仍走原模板，不转云端；额外执行显示为本地运行。

## 面积分界与实测

常量 `PART_TEXT_SMALL_REPAIR_COVERAGE = 0.04`，按**膨胀并保护 ignored 后的蒙版并集 / 整件像素数**计算。≤4% 先 LaMa；>4% 直接尝试一次同模型局部去字。没有模型上下文时仅生成待审阅免费候选。

依据：400×240 离线夹具中，40×8 文字框膨胀后覆盖 **0.55%**，150×50 框膨胀后覆盖 **10.4417%**。4% 取在这两个实测范围之间，保守限制本地抹底范围；它是工程分流阈值，尚未用真实 LaMa 大样本证明为最优阈值。

| 用例 | LaMa 次数 | 额外模型次数 | 结果 |
| --- | ---: | ---: | --- |
| 小残字，正常免费修补 | 1 | 0 | OCR 清零且质量通过才自动采用 |
| 大残字 | 0 | 1 | 通过 OCR 与质量检查后采用 |
| 小区域 LaMa 明显异色 | 1 | 1 | 同模型局部去字，记录 LaMa 曾可疑 |
| 大残字，模型失败 | 1（退回候选） | 1（失败也记账） | 保留候选，不自动采用 |
| 预算阻断 | 1（免费候选） | 0 | 不计额外请求，显示阻断原因 |

模型和 LaMa 在以上执行器测试中均为确定性桩；不能据此宣称真实模型修复质量已通过。

## 模糊指标与校准

采样最长边768。比较蒙版内部与其外圈：外圈半径为采样蒙版面积平方根的25%，限制4–48像素；按24级色阶分箱取覆盖90%的周边主色，最多16色。对黑、白衬底下的可见 RGB 同时比较，最大通道差>24 算周边主色之外的颜色。

满足任一条件提示可疑：

- 异色占整个蒙版或某个32×32局部块至少35%；局部块至少64个异色样本。采用局部块是为避免较大蒙版把单团糊块的面积摊薄。
- 周边相邻像素平均 RGB 变化≥4，而区内/周边纹理比<0.22。

两侧至少各64个有效样本；近全透明像素不作为背景主色。阈值为通用数值，产品代码没有样本文件名、坐标或图片特判。

| 样本 / 区域 | 异色总体 | 最大局部异色 | 区内/周边纹理 | 判定 |
| --- | ---: | ---: | ---: | --- |
| sofa，原图 `[1000,1350,550,400]` | 9.7340% | 65.9180% | 0.6286 | 可疑 |
| sofa，原图 `[1000,1450,400,250]` | 7.2583% | 38.7695% | 0.8862 | 可疑 |
| sofa，正常区域 `[1700,1500,300,200]` | 0% | 0% | 0.1653（外圈纹理2.2965<4） | 正常 |
| 纯色背景，干净补字区 | 0% | 0% | 1（两侧纹理均0） | 正常 |
| 保持完整的棋盘纹理 | 0% | 0% | 0.9909 | 正常 |
| 连续渐变 | 0% | 0% | 1.0034 | 正常 |
| 用已有主色抹平纹理 | 0% | 0% | 0（外圈11.6895） | 可疑，仅纹理触发 |
| 纯色底新增过渡色块 | 100% | 100% | 1（两侧纹理均0） | 可疑，仅颜色触发 |

原图确为2928×2832。任务所述约 `[600,900,300,200]` 在原图像素坐标中落在鹿头，测得异色1.0270%、局部0%，未拦；真实沙发糊块位于更下方。`sofa-diagnostic.png` 带原图坐标网格。五个不同大小、确实覆盖沙发糊块的框均被拦下。该块还有 Alpha 损失：较紧框平均 Alpha221.68、最低129，正常沙发区域平均253.68；仅 RGB 检查会漏掉这一类问题。

以上实图检测直接使用给定模糊结果作为候选，并非本轮实际跑 LaMa 得到的结果。全部数值见 `repair-quality.json`。原始失败测试先证实旧路径仍调用了 LaMa（1≠0）；新测试再覆盖正反例及不自动采用，没有放宽原有像素、字体、导出或取消断言。

## 测试与截图

复现离线项：`node scripts/run-p16-t-tests.mjs`。每项端口1670，缓存/临时目录全部在任务 G 盘目录；模型请求为桩，浏览器仅允许本机测试服务及 data/blob。`test-parts-text-quality-runtime` 使用的色彩基准若缺失，入口会先生成本地离线色彩测试结果。

| 检查 | 退出码 |
| --- | ---: |
| `test-parts-text-repair-runtime` | 0 |
| `test-parts-text-repair-quality` | 0 |
| `test-parts-text-repair-integration` | 0 |
| `test-parts-text-sheet` | 0 |
| `test-parts-text-vector` | 0 |
| `test-parts-text-sheet-runtime` | 0 |
| `test-parts-text-vector-runtime` | 0 |
| `test-parts-text-color` | 0 |
| `test-parts-text-dedup` | 0 |
| `test-parts-text-only` | 0 |
| `test-parts-text-quality` | 0 |
| `test-parts-merge-text` | 0 |
| `test-parts-text-refresh-runtime` | 0 |
| `test-parts-text-quality-runtime` | 0 |
| `test-parts-ocr-auto-runtime` | 0 |
| `p13-redraw-bench` | 0 |
| `test-parts-text-color-real`（本轮结果复用） | 0 |
| `npm run build …`（含 tsc） | 0 |
| `git diff --check` | 0 |

最终各脚本退出码见 `test-results-latest.json` 和汇总 `summary.json`；逐项日志同目录。`test-parts-text-vector-runtime` 内含原生 SVG 文字外接框的隔离浏览器子测试。P12 自动文字、P13 六件重绘 dry-run 仍为隔离本地服务/模型，后者实际12次请求=6次重绘+每件1次局部去字，12条用量记录，不以旧的固定6次掩盖新增请求。

旧测试中“图2本地抹字”“无条件免费自动采用大区域”的预期已改为新契约；字体、文字归属、导出、遮挡、透明、取消、蒙版外零通道差等原有断言保留。导出测试改用实际的显式本地去字候选，避免把红色标注图拿来冒充干净底板。

`npm run build -- --configLoader runner --outDir work/build-cache/p16-t/dist`：退出0，含 TypeScript 检查。仅有现有的大分块体积提示。`git diff --check`：退出0。

截图使用真实文字组件、真实 InfoTip/PopLayer 和主题 CSS，等待浮层动画结束；所有按钮都在视口内：

- [浅色](text-repair-light.png)、[深色](text-repair-dark.png)、[黑色](text-repair-black.png)。
- [520×880窄窗口](text-repair-narrow.png)。
- [模型局部去字与额外次数](text-repair-model-billing.png)：两次明确手动尝试，一次失败、一次成功，不是自动重试。

## Claude 在沙箱外补验

本轮未执行真实 OCR/LaMa、真实模型请求、原生 MOMO 桌面、Photoshop/Illustrator/Acrobat 回开、GPU/ComfyUI 或整套回归。真实模型修复质量仍未验证。下列操作由 Claude 按既有授权在沙箱外完成；不要为了本轮重启用户软件或新增真实付费模型请求。

先在本机只读核验现有 Python 和模型位置，显式设置 `MOMO_POSTER_PYTHON`、`MOMO_POSTER_MODELS`（P12 同时设 `MOMO_QA_PYTHON`），不读 AppData。临时目录沿用 G 盘，端口1670：

```powershell
$env:TEMP = "$PWD/work/build-cache/p16-t-real"
$env:TMP = $env:TEMP
$env:TMPDIR = $env:TEMP
$env:MOMO_QA_CACHE = $env:TEMP
$env:MOMO_QA_PORT = '1670'
$env:MOMO_QA_PYTHON = $env:MOMO_POSTER_PYTHON
node scripts/p12-text-real-e2e.mjs --out work/build-cache/p16-t-real/p12
node scripts/p13-multisample.mjs --python $env:MOMO_POSTER_PYTHON --models $env:MOMO_POSTER_MODELS --out work/build-cache/p16-t-real/multi
node scripts/p13-redraw-bench.mjs --python $env:MOMO_POSTER_PYTHON --models $env:MOMO_POSTER_MODELS --out work/build-cache/p16-t-real/bench.json
```

以上三项本地模型为真实推理，绘画模型仍应保持测试桩。再按主仓验收安排运行 `node scripts/test-parts-text-groups.mjs`（涉及原生 PDF/TIF/Rust，不属于本次沙箱前端检查），原生宿主已有运行时遵守不自动重启约定。完整回归统一由主仓执行。

## 文件清单

- 程序：`src/core/{partsText,partsPrompt,quickElements,types}.ts`；新增 `src/core/partsTextRepair.ts`。
- 界面：`QuickElementsPanel.tsx`、`parts/PartTextControls.tsx`、`parts/PartSheetTextControls.tsx`；新增 `parts/PartTextRepairStatus.tsx`。无控件重排、无新全局设置或依赖。
- 测试：新增三个 `test-parts-text-repair-*.mjs` 与 `run-p16-t-tests.mjs`；同步调整相关旧文字测试和 P13 隔离重绘测试的输入契约/计费计数。
- 文档：`docs/使用说明/MOMO拆件去字-使用说明.md` 与本 QA 目录。

已尝试按项目要求清理构建与测试缓存，但自动审批在执行前拒绝了删除命令，仅返回 `blocked by policy`。未换命令或工具绕过；`work/build-cache/p16-t` 保留，释放0字节。本目录证据、复制来的夹具和 `node_modules` 均保留；详情记录在 `summary.json`。

### 完整源码、测试与说明文件清单

```text
scripts/p13-redraw-bench.mjs
scripts/p13-speed-harness.mjs
scripts/test-parts-merge-text.mjs
scripts/test-parts-ocr-auto-runtime.mjs
scripts/test-parts-svg-text-runtime.mjs
scripts/test-parts-text-quality-runtime.mjs
scripts/test-parts-text-refresh-runtime.mjs
scripts/test-parts-text-sheet-runtime.mjs
scripts/test-parts-text-sheet.mjs
scripts/test-parts-text-vector.mjs
src/core/partsPrompt.ts
src/core/partsText.ts
src/core/quickElements.ts
src/core/types.ts
src/modules/canvas/QuickElementsPanel.tsx
src/modules/canvas/parts/PartSheetTextControls.tsx
src/modules/canvas/parts/PartTextControls.tsx
docs/使用说明/MOMO拆件去字-使用说明.md
scripts/run-p16-t-tests.mjs
scripts/test-parts-text-repair-integration.mjs
scripts/test-parts-text-repair-quality.mjs
scripts/test-parts-text-repair-runtime.mjs
src/core/partsTextRepair.ts
src/modules/canvas/parts/PartTextRepairStatus.tsx
```


## T2：真实 OCR 端到端测试改用新去字契约

本轮只修改测试：`scripts/p12-text-real-e2e.mjs` 及其直接引用的 `p12-text-real-browser.mjs`、`p12-text-real-native.mjs`，并追加本节与 [T2 证据](t2/summary.json)。保留上一轮未提交成果，无产品代码或界面改动，不派发、不提交、不推送。端口1672，临时目录 `work/build-cache/p16-t2`。未找到独立 `p16-common.md` 或适用 `CLAUDE.md`，沿用任务消息中的通用约定。

主场景 single / merged / mixed 的模型桩从实际收到的图1、图2像素差恢复红色标注范围，按连通区域外圈中值色填充，只改标注像素；不读取产品蒙版、OCR 行或样本坐标。检查图1原像素、图2同尺寸半透明红色标注、全部待去文字及区域外保护提示。保留“残字清零”“自动采用清底候选”“仅一次绘画桩且原始返回保留”“底板像素确实改变”。新流程直接采用已干净的模型返回值时没有 LaMa 候选，“自动采用”由产品实际使用该底板、无复检错误和无残字证明；另记 `directModelAccepted`，没有伪造候选采用状态。原始返回保留改为与本次模型实际返回值比较。

新增默认场景 `uncooperative`：两次都返回带字图1，大残字只允许额外一次同模型原生蒙版局部去字；再对同一结果触发两次自动处理，检查不会继续调用。使用真实用量 store 的聚合记录，要求模型调用、calls 和 images 均为2、fails为0；候选保留且未采用。打开真实 `PartTextRepairStatus` 浮层验证原因可见，并保存[待审阅状态截图](t2/dry-run/uncooperative/review-status.png)。主场景继续跑原有预览、像素、墨迹、PSD/SVG/PDF 检查；不听话场景单独验证待审阅状态，不把它当成应去净并可导出的结果。

“合并保留全部已识别文字”改为“不丢文字”：NFKC、去空白、转小写后，合并前每行须包含在合并后某行中。新增“合并后无完全重复文字行”，在渲染或去重前检查实际合并文本并记录缺失/重复行 ID 与坐标。

### T2 实测与尚未通过项

修改前旧桩的三个 dry-run 主场景各失败6项：深色像素、秋日/限定美好残字、自动采用、一次绘画桩、底板改变；退出1。[修改前报告](t2/before/report.json)。修改后默认 dry-run 的 single、merged、mixed、uncooperative、text-only 共5个场景通过，退出0；其中主场景各25/28/28条检查、不听话场景16条。[最终报告](t2/dry-run/report.json)。`acceptancePassed` 仍为 false，仅 `dryRunHarnessPassed` 为 true。

| 场景 | 绘画桩 / 用量 calls | 额外去字 | 自动采用 | 底板变化像素 | 框外变化 / 最大通道差 |
| --- | ---: | ---: | --- | ---: | --- |
| single | 1 / 1 | 0 | 是，直接采用 | 15401 | 0 / 0 |
| merged | 1 / 1 | 0 | 是，直接采用 | 15401 | 0 / 0 |
| mixed | 1 / 1 | 0 | 是，直接采用 | 15401 | 0 / 0 |
| uncooperative | 2 / 2 | 1 | 否，保留候选 | 0（未采用） | 0 / 0 |

以上是合成图与本地引擎桩的数值。大残字覆盖率16.4127%；不听话结果被质量守门拒绝后保留免费 LaMa 候选，浮层显示“模型局部去字未完成……未自动采用；已保留 LaMa 候选”。没有把桩值当作真实 OCR/LaMa 修复质量。

**既有产品重复行未通过，留待后续修复。** 最小诊断直接调用产品 `supplementPartTextLines`，输入“填充：”“100%”两条旧行及一条完整 OCR 行，输出两条“填充：100%”；不丢文字为 true，无重复为 false。[诊断证据](t2/merge-line-diagnostic.json)。来源是 `src/core/partsTextSheet.ts:105` 的补行函数：110行遍历每个 covered 旧行，113行逐一扩成同一完整行；`src/core/partsText.ts:113` 调用、119行保留整个返回数组。此诊断不使用真实 OCR，也不声称已在本轮真实截图复现；诊断命令退出0仅表示成功复现问题，**不代表“无重复”验收通过**。端到端新断言遇到这种结果会如实失败，没有过滤、去重或放宽。

Claude 已在基线与 P16-T 实跑中报告的四项失败，本轮保持原断言与数值门槛：原文字区域深色像素比例<0.1、每条最终文字墨迹 IoU≥0.70、墨迹中心偏移≤原墨迹短边0.25、PDF 可检索至少一条原生文字。框外逐通道容差仍为0，授权框外扩参数仍为12% / 至少2px / 再加1px。修改前后 constants 完全一致，11个已记录产品文件哈希一致。四项真实环境问题本轮未重跑、未修复，合成 dry-run 通过不代表它们已解决。

### T2 检查退出码

| 检查 | 退出码 |
| --- | ---: |
| 修改前 `p12-text-real-e2e --dry-run --scenario single,merged,mixed` | 1（旧桩失败已复现） |
| 修改后默认 `p12-text-real-e2e --dry-run`，共5场景 | 0 |
| `node --check`，三个修改的 mjs 分别检查 | 0 / 0 / 0 |
| `test-parts-text-repair-runtime` | 0 |
| `test-parts-text-repair-quality` | 0 |
| `test-parts-text-repair-integration` | 0 |
| `test-parts-text-sheet` | 0 |
| `test-parts-text-vector` | 0 |
| `test-parts-text-sheet-runtime` | 0 |
| `test-parts-text-vector-runtime`（含 SVG 墨迹和 sheet 子检查） | 0 |
| `test-parts-text-color` | 0 |
| `test-parts-text-dedup` | 0 |
| `test-parts-text-only` | 0 |
| `test-parts-text-quality` | 0 |
| `test-parts-merge-text` | 0 |
| `test-parts-text-refresh-runtime` | 0 |
| `test-parts-text-quality-runtime` | 0 |
| `test-parts-ocr-auto-runtime` | 0 |
| `p13-redraw-bench --dry-run` | 0 |
| `git diff --check` | 0 |

16项离线检查的命令、耗时、退出码与日志见 [offline-results.json](t2/offline-results.json)。颜色质量检查读取上一轮同一产品补丁的 `work/build-cache/p16-t/test-parts-text-color-real/color-real.json`，未重复该项采样。测试输出、临时文件和缓存均在 G 盘；三个 mjs 保持原 CRLF。原生 PDF 辅助脚本只调整编译落点到当前工作区 `src-tauri/target`（显式 target、环境变量和可执行文件路径一致），未改根 `.cargo/config.toml`；本轮只做其语法检查，未编译 Rust。

### T2 Claude 在沙箱外补跑

本轮未跑真实 OCR/LaMa、原生 PDF/Rust/检索、真实模型、原生 MOMO 桌面、GPU/ComfyUI 或整套回归；无产品改动，未另做前端构建。沿用 Claude 已核验的 Python/模型环境，不读 AppData，不自动下载或更换解释器。绘画请求仍由脚本桩接管，不新增真实付费出图。

在本工作区运行以下完整 PowerShell 命令，`--image` 固定为工作区内夹具：

```powershell
Set-Location 'G:/Project/momo-wt/p16-t'
# MOMO_POSTER_PYTHON / MOMO_POSTER_MODELS 使用 Claude 此前在沙箱外已核实的值。
if (-not $env:MOMO_POSTER_PYTHON -or -not $env:MOMO_POSTER_MODELS) {
  throw '请先设置已核验的 MOMO_POSTER_PYTHON 和 MOMO_POSTER_MODELS'
}
$env:MOMO_QA_PYTHON = $env:MOMO_POSTER_PYTHON
$env:TEMP = "$PWD/work/build-cache/p16-t2-real"
$env:TMP = $env:TEMP
$env:TMPDIR = $env:TEMP
$env:MOMO_QA_CACHE = $env:TEMP
$env:MOMO_QA_PORT = '1672'
$env:CARGO_TARGET_DIR = "$PWD/src-tauri/target"
New-Item -ItemType Directory -Force -Path $env:TEMP | Out-Null
node scripts/p12-text-real-e2e.mjs --image work/build-cache/parts-fixtures/autumn-poster-screenshot.png --scenario single,merged,mixed,uncooperative --out work/build-cache/p16-t2-real/p12
$realExit = $LASTEXITCODE
Write-Output "p12-text-real-e2e exit=$realExit"
```

预期旧桩导致的第三类失败消失；上面的四项基线失败继续按原门槛如实报告，不应把整条命令预期为全绿。若合并后实际出现重复完整行，新“无完全重复文字行”也必须失败。重点核对三主场景仅1次绘画桩及自动采用、框外0差异；uncooperative总调用及用量均2、候选未采用且提示可见。真实补跑结果另存，不覆盖本轮 dry-run 证据。

本轮已将完整报告、产物和关键截图另存到 T2 证据目录（整个 `docs/qa/p16/t/` 约6.9MB，低于20MB）。清理 `work/build-cache/p16-t2` 前已核实实际路径在本工作区、无链接点、无 scripts/src/tools 路径引用，node_modules条目数26。自动审批在执行删除命令前返回 `blocked by policy`，未换命令或工具绕过；保留26183052字节临时缓存，释放0字节，node_modules仍为26条。详见 [清理记录](t2/cleanup.json)。
