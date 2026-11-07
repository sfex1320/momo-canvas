# P13-W19 字体导出、文字去重与最终回归

最终驱动退出 **0**：**144 项通过、13 个脚本预期失败、5 项未执行、0 个意外失败**。预期失败保留原退出码1，未计为通过。真实连续渐变为 **14/20 组通过、6/20 组失败**。全部证据与逐脚本命令、耗时、日志路径见 [summary.json](summary.json)。基线树：`38cbc0a6de3cd379e12c9cc4d1cf4e0502fcbe4c`。

## 根因和产品修复

字体 ZIP 缺失是测试夹具与 W16 正常去重冲突，非产品字体回归。原夹具把 Noto Sans、Arial、Noto Serif 三个部件的“2027”放在同一坐标；实际导出只保留最上层 Noto Serif，而该项故意缺 filePath，所以 fonts/NotoSans.ttf 不存在。诊断确认生产 posterFonts JavaScript 控制流和隔离 IPC 桩正确传递 filePath；本机字体表夹具1654/1654项有路径。现把三行放到互不重叠的位置，字体测试原11条断言全部保留：PSD/TIF两次开源字体复制、ZIP原始字节、商业字体排除、缺路径、复制失败和缺省不附带都通过。产品 partsFontMatch.ts、posterFonts 和字体复制逻辑未修改。

产品问题来自去重的附带几何计算：即使只有一个带文字部件，也直接读取 item.box[2]；缺 box/sourceBox 或非法尺寸会使④和共用导出路径抛错。现在单个带渲染文字的部件不进入去重；部件框、源文字框、源/结果尺寸及映射后框须有限且宽高为正才比较。无效几何的原渲染层继续输出，即使其他有效行已经发生去重也保留。去重路径移除非空断言，未加整体 try/catch。旧草稿此前可能在④预览或 PSD/TIF/ZIP/SVG/PDF 导出时崩溃，本次恢复其原有渲染层输出。

跨部件覆盖阈值仍为 `PART_TEXT_DUPLICATE_COVERAGE = 0.7`。最长内容、顶层归属、隐藏行保留规则不变。测量超过5ms后按 job 对象身份加入 WeakMap；新 job 的改字、调序、显隐或异步补字重新计算，旧对象随 GC 回收。未改付费结果指纹输入，未改矢量算法。新增 [test-parts-text-dedup.mjs](../../../../scripts/test-parts-text-dedup.mjs) 的 39 项旧稿/去重兼容性检查通过。

## 性能实测

Chromium，合成30部件、100行（每部件3–4行，同文不同位置），每次完整遍历30个 partsAssemblyTexts 调用；25次新 job 和25次同 job 复用。这里测去重调用，不是整个④的像素合成耗时。真实重复行及全部导出语义另由文字质量运行时验证。原始数据见 [text-dedup.json](text-dedup.json)。

| 30次全量调用 | 修复前 | 修复后 |
|---|---:|---:|
| 首次 | 11.2ms | 1.9ms |
| 新 job 中位数 / P95 | 7.6 / 8.4ms | 0.6 / 1.0ms |
| 同 job 中位数 / P95 | 6.0 / 7.3ms | <0.1 / 0.1ms |

## 驱动与执行

一条命令：`node scripts/run-p13-integ.mjs`。先独立 tsc、定向构建，再顺序运行全部离线叶子。旧重复总控不再嵌套执行，其原因在 summary.excluded；没有因此略过叶子测试。新增 W14/W16/W17/W18 的连续渐变合成和真实矩阵、窄带、缓存、回退及UI、透明件、文字质量和取色、结构优化及UI、快照回归均已覆盖。

| 配置 | 未设置时 | 本轮 |
|---|---|---|
| MOMO_QA_CACHE | 当前工作区 work/build-cache/p13-integ | work/build-cache/p13-fix19/integ |
| MOMO_QA_EVIDENCE | 当前工作区 work/build-cache/p13-integ | docs/qa/p13/p13-fix19 |
| MOMO_QA_BASELINE_REF | 本任务基线38cbc0a6… | 同左 |
| MOMO_QA_DIST | MOMO_QA_CACHE/dist | work/build-cache/p13-fix19/dist |
| MOMO_QA_PORT | 1473 | 1485 |

各叶子的日志和大产物仍写入独立缓存，证据目录仅放汇总。构建、npm、Vite、浏览器和临时文件均在 G 盘；未安装依赖。`--list` 查看清单与依赖，`--inputs` 查看输入指纹。`--resume` 核对产品、脚本、夹具、配置、环境、基线、端口与实际日志后复用原退出码；输入变化拒绝复用，驱动自测始终重验。

生产依赖明确排序：取色 color-real.json → 文字质量运行时；结构优化真实测试 autumn-compact.json → 优化UI；投影实际文件 → 投影UI；新增真实快照生产者 → vguard快照；核心性能自动先跑指定基线before；生产Worker读取配置的dist。全套自产产物依赖均通过，不再依赖其他轮次缓存。Vite统一限定入口并忽略 work/docs/src-tauri。

完整实际首轮为143通过、7已分类失败、7待核对失败、5未执行，退出1。其中构建的Windows引号传递错误已修正；其余待核对项均核实为任务给定的历史夹具/渐变失败。末次续跑独立补验构建与驱动自测，复用同一补丁、环境和输入的已验证结果。依据见 [input-review.json](input-review.json)，原全量和末次记录均保留在本目录run-*.json；旧失败构建保留于最终build.attempts。期间新命令进程一度返回Windows1909，之后同一通道恢复；没有更换账户或权限。

## 验证

| 必需脚本 | 退出码 | 实际耗时 |
|---|---:|---:|
| `test-parts-font-files.mjs` | 0 | 11.441s |
| `test-parts-pdf-font-fallback.mjs` | 0 | 0.305s |
| `test-parts-text-quality.mjs` | 0 | 2.390s |
| `test-parts-text-quality-runtime.mjs` | 0 | 6.322s |
| `test-parts-export.mjs` | 0 | 16.651s |

独立 tsc退出0；`npm run build -- --configLoader runner --outDir work/build-cache/p13-fix19/dist`退出0。仅有既有大chunk提示。新驱动自测退出0，验证环境配置、依赖顺序、失败分类和真实矩阵完整性；超时、未知错误、额外失败门均不能算预期失败。五项原始记录另见 [core-verification.json](core-verification.json)。

11个历史夹具失败：

| 脚本 | 原因 | 原退出码 |
|---|---|---:|
| `test-vector-structured-joints.mjs` | 缺历史画板 1.png | 1 |
| `test-vector-structured-manual.mjs` | 缺历史画板 1.png | 1 |
| `test-vector-structured-refit.mjs` | 缺历史画板 1.png | 1 |
| `test-vector-svg-audit.mjs` | 缺 11 份真实 V2 SVG 夹具（当前为 0）；其余四个审计用例通过 | 1 |
| `test-parts-clean.mjs` | 缺 P9b 冻结 partsClean.ts 历史源码夹具 | 1 |
| `test-parts-mask.mjs` | 缺历史去字夹具 notext-p02.png | 1 |
| `test-vector-alpha-native.mjs` | 缺历史 duck-2880 / 画板原图 | 1 |
| `test-vector-structured-automatic.mjs` | 缺画板原图及历史语义证据 | 1 |
| `test-vector-structured-parity.mjs` | 缺画板原图及历史语义证据 | 1 |
| `test-vector-structured-simplify.mjs` | 缺历史 duck-192.png | 1 |
| `test-vector-svg-structure.mjs` | 缺历史 duck-192.png | 1 |

此外 `test-run-task-coverage.mjs` 原退出1，保留登记清单与现状不符的已知失败。上列原测试与基线blob一致，相关矢量源码与基线一致，缺文件/缺SVG计数都在原断言处失败；没有修改断言或制造夹具。[historical-failures.json](historical-failures.json) 记录逐项对照方式和实际日志。

真实矩阵脚本原退出1；六组保留失败：

| 组 | 未通过的门 |
|---|---|
| newyear/auto | falseEdges |
| newyear/4 | falseEdges |
| arch/auto | buildings、falseEdges |
| arch/2 | buildings、falseEdges |
| arch/4 | buildings、falseEdges |
| arch/8 | buildings、falseEdges |

20组无缺漏/重复，失败门、失败列表与子进程退出码逐项一致，未发生额外崩溃。其他14组通过；详见 [continuous-matrix.json](continuous-matrix.json)。这些失败不计入通过。

未执行的真实环境组：

| 脚本 | 环境组 | 状态 |
|---|---|---|
| `test-parts-pdf-layers.mjs` | rust | 未执行，未计为通过 |
| `test-parts-text-groups.mjs` | rust | 未执行，未计为通过 |
| `test-vector-gpu-real.mjs` | gpu | 未执行，未计为通过 |
| `p12-text-real-e2e.mjs` | python | 未执行，未计为通过 |
| `test-parts-pdf-font-fallback.mjs#native` | rust | 未执行，未计为通过 |

默认运行离线组；真实组分别用 MOMO_QA_RUN_RUST / GPU / PYTHON=1 显式启用已准备好的环境，Python还需本工作区明确的解释器与模型路径。本轮未启用上述真实环境。字体、OCR/LaMa和导出边界的隔离桩不能替代这些验收，也没有声明Photoshop GUI或原生MOMO操作通过。

## 范围与旧证据

代码变更共21个文件：

- `scripts/p12-group-harness.mjs`
- `scripts/p12-text-real-e2e.mjs`
- `scripts/qa/p13-integ-vite.mjs`
- `scripts/run-p12-group-regression.mjs`
- `scripts/run-p13-integ.mjs`
- `scripts/test-parts-font-files.mjs`
- `scripts/test-parts-merge-text.mjs`
- `scripts/test-parts-text-quality-runtime.mjs`
- `scripts/test-quick-elements-runtime.mjs`
- `scripts/test-vector-color-merge-runtime.mjs`
- `scripts/test-vector-parts-vision-runtime.mjs`
- `scripts/test-vector-parts-vision.mjs`
- `scripts/test-vector-structured-gradient-real.mjs`
- `scripts/test-vector-structured-gradient-runtime.mjs`
- `scripts/test-vector-structured-gradient.mjs`
- `scripts/vector-vspeed-utils.mjs`
- `src/core/partsAssembly.ts`
- `scripts/p13-vguard-snapshot-fixtures.mjs`
- `scripts/qa/p13-integ-policy.mjs`
- `scripts/test-p13-integ-driver.mjs`
- `scripts/test-parts-text-dedup.mjs`

其余新增内容仅本证据目录。旧写入默认路径已改为work/build-cache：p12-group、p12x-textstate、quick-elements-20261010、vector-structured-p12。最终驱动对545个既有已跟踪证据文件进行前后哈希比较，变化0；指定四个旧目录的git status无新增修改。逐文件范围、原有测试断言对照及工作区换行记录见 [scope-audit.json](scope-audit.json)。Git core.autocrlf=true，索引LF与原工作文件CRLF有区别；原CRLF文件保持CRLF，run-p12-group-regression原LF保持LF。

未改AGENTS.md、Rust/Python产品代码、设置或全局账户；未提交、未推送、未启动/重启MOMO，无真实付费生成。大文件、dist和全部运行产物只留在缓存。
