# P13-W16 文字质量修复

工作区 `p13-textq`，基线树 `9f04125278a900a6c6c70ac350c3ee646734bc65`。由 Codex 本人实施，未派发 Agent、未提交或推送。构建与临时文件在 `work/build-cache/p13-textq`，隔离浏览器端口 1475。

## 结果与保留失败

真实像素 109 行全部重新执行，逐行 P12 / W2 / 新算法 / truth 见 [color-rows.md](color-rows.md)，完整数值见 [color-real.json](color-real.json)。本轮未修改用户夹具；使用 Claude 已修正的 `gongfu/7` truth `{max:90}`。

- truth 为 **78/78**，31/31 无 truth 行通过独立对比度检查，严格脚本退出 **0**，没有豁免失败行。
- `gongfu/7`「拾光逐梦年度盛典」仍取 `#000000`，P12 为 `#070808`；Claude 确认上一轮是标注正则错误，已在夹具修正。本轮只重新生成证据，未改取色算法，也未按文字或样本设置规则。原图证据：[review-gongfu-7.png](review-gongfu-7.png)。
- 无 truth 的 31 行全部满足选色对比度不低于最大稳定对比度 60%。当前没有需要逐行解释的不变量失败。瓶身反光场景也包含在内：[review-contrast.png](review-contrast.png)。
- `complex-44` 的「二余路线·随心出发」框 `[62,237,354,19]` 与「随心出发」框 `[263,215,137,43]` 的交叠为 `2603/5891=44.186%`。按指定 **70%** 规则不能去重，因此此个案仍保留；未调低门槛。证据：[review-complex-44-0.png](review-complex-44-0.png)、[review-complex-44-2.png](review-complex-44-2.png)。

## 根因、算法与常量

### 取色

代码验证了报告中的根因：W2 对稳定像素只要求一个方向存在陡峭色差，笔画旁的背景也可投票；渐变内部背景未必在外圈色簇中，细笔画因此被背景票数压过。缺少稳定核心时，原算法的前景中位数还会把小字拉向抗锯齿中间色。

新算法从 OCR 区域外扩背景拟合 RGB 平面，以像素相对局部平面的反差识别墨迹。使用平面而非仅由外围约束的二次曲面，避免在框内凭空拟合出极值。拟合 4 次，Cauchy 残差尺度 20，矩阵正则 `1e-6`；外扩为短边 8%，限制 3–20px。背景点采样间隔为区域周长尺度除以 500，至少 1px。

保留原有 Alpha 门槛 200、3×3 核心稳定阈值 18、量化步长 16、色簇合并差 24、2px 外圈。相对背景反差至少 18；核心不足 `max(12,前景数×15%)` 时使用全部前景。簇评分为「最强 20% 像素的平均反差平方 × log2(1+簇像素数)」，面积仅作对数支持，避免大片反光压过细笔画。稳定核心取原像素中位数；小字降级取最强 20% 的颜色中位数。保留最多 4 个候选、份额和置信度；细笔画置信度上限仍为 0.45。

大区域以 60000 像素预算估算整步采样间隔 `floor(sqrt(area/60000))`，最小 1；背景和外圈继续单独采样。所有判定只依赖像素和区域，没有读取文字、样本 ID、truth 或字体标签。

无标注行的独立检查不调用拟合器：框内 Alpha≥200，四邻居至少三个通道差≤18；附近方环半径为短边 18%，至少 3px，取方环中位数作局部背景，以至少 8 个稳定像素支持的最大反差检查 60% 门槛。最终检查已从初版的比例支持改为固定 8 像素，门槛更严格。

### OCR、去重与字体

- `sheetTextsFromOcr` 以 Unicode `[\p{L}\p{N}\p{Sc}]` 检查是否包含字母、数字或货币符号。纯表情/标点/符号进入现有 ignored，手动恢复仍可采用。单个 `￥`、`$`、`€` 保留。
- `deduplicatePartTextRows` 是纯函数。先把旧结果图局部坐标映射到总稿；文字 NFKC、去空白、转小写后，相同或互相包含且交叠≥较小框 70% 才去重。输入取 `partsAssemblyItems(job,true)` 底→顶顺序；部件或单条文字隐藏时原样输出，不参加比较。内容留最长，等长留最上层；渲染归属始终取重复组中最上层的可见部件。内容来自别件时，保留内容行全部渲染属性和总稿坐标，只把 `text.id` 换成归属行 ID。无重复时原数组原样返回。`partsAssemblyTexts` 供④图层面板、预览、画布、PSD/TIF/SVG/PDF/ZIP共用。草稿、重绘指纹和 `partTextRemovalMask` 输入不变；被省略的行仍参与自己部件的去字。
- `complex-41` 实际移除了 4 条跨部件重复：`子`、一条 `89`、一条 `每日限量100份`、`199包邮`。「把慢」等文字不相符者保留。手改文案后实时重新判断。
- 装饰字体（登记名特征及书写/未知装饰风格）只能以**未加许可权重**的距离≤0.73入选；拒绝后继续查下一候选。普通字体保留原绝对/相对规则。字号簇共同匹配与同簇继承也执行装饰门禁。14 条记录的装饰误选全部拒绝；绝对命中的装饰字体仍可选。
- 全角字符进入中文分支。兜底先试宋体/Times，再按明确顺序查本机常见标准字体，均不可用才使用原有覆盖回退并提示用户。保留 W2 的拉丁脚本排除和全文字形检查。

## 性能与兼容

同一浏览器、同一真实像素，交替执行 W2/新算法，各 3 次取中位数：

| 行 | 框面积 | W2 | 新算法 | 新/W2 |
|---|---:|---:|---:|---:|
| exhibition/2 | 680901px | 2339.5ms | 267.8ms | 0.114 |
| exhibition/13 | 325042px | 1099.1ms | 236.7ms | 0.215 |

109 行单次采样总计见 `color-real.json` 的 `timings`；脚本对大行耗时设有不超过 W2 两倍的硬断言。以上为本轮本机实测，不外推其他硬件。

[text-quality-runtime.json](text-quality-runtime.json) 验证：

- 真实 `AssemblyLayers` 组件只有 1 个文字子层；PSD 真编码/回读、SVG、PDF输入和ZIP均只有「满199包邮」一次；TIF真实 Layr 输入只有 1 个 `TySh` 原生文字块。
- 两份底板经产品蒙版与合回流程后，对应文字区域深色像素均为 0。修补模型是确定填色桩，**不是本轮真实 LaMa 质量验收**。
- exhibition 真实像素的 2、0、2 均为 `textOnly:true`，残余比例均为 0。真实气球误识别行 ignored=1、原生行=0、去字蒙版非零像素=0。
- 无重叠且含原生文字的任务，与基线组装实现的图层、合成PNG、PSD、SVG、ZIP逐字节一致；TIF 的 Layr/PNG 输入及 PDF 的 SVG 输入逐字节一致。ZIP 时间固定，比较不受打包时刻影响。未宣称原生 PDF 最终文件逐字节验收成功。

## 命令与退出码

环境：`TEMP/TMP/TMPDIR=<本工作区>/work/build-cache/p13-textq`，`MOMO_QA_PORT=1475`，`MOMO_QA_NODE_MODULES=C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules`。脚本/构建日志均在任务缓存；旧测试的大型产物放在缓存的 `regressions/`，不放本证据目录。

| 命令 | 退出码 | 结论 |
|---|---:|---|
| `node scripts/test-parts-text-color-real.mjs` | 0 | r2 重新执行：78/78 truth，31/31 对比度，大行性能通过 |
| `node scripts/test-parts-text-quality.mjs` | 0 | r2：11组断言，含新层序/归属/隐藏规则及原Unicode/字体检查 |
| `node scripts/test-parts-text-quality-runtime.mjs` | 0 | r2：9组场景、真实④交互/像素、PSD回读、共用导出、无重叠字节对照 |
| `node scripts/run-p13-textq-regressions.mjs` | **1** | r2：9项全重跑，7通过；以下两项既有PDF失败保留 |
| `node scripts/test-parts-ocr-auto-runtime.mjs` | 0 | 最终版本定向重跑 |
| `node scripts/test-parts-text-only.mjs` | 0 | 本工作区未出现硬编码基线失败，最终版本重跑通过 |
| `node scripts/test-parts-font-match.mjs` | 0 | 同字号簇、覆盖、度量、回退等原有断言通过 |
| `node scripts/test-parts-font-latin.mjs` | 0 | 1654项真实字体表与14行实际匹配通过 |
| `node scripts/test-parts-export.mjs` | 0 | 35组原有导出检查通过 |
| `node scripts/test-parts-text-sheet.mjs` | 0 | 原有行合并/坐标检查通过 |
| `node scripts/test-parts-text-color.mjs` | 0 | 8组原有像素检查，最终版本重跑通过 |
| `node scripts/test-parts-pdf-font-fallback.mjs` | **1** | 既有测试桩缺少 `cachePartTextRendered`；基线树同样退出1 |
| `node scripts/test-parts-text-groups.mjs` | **1** | 前6项通过（含真实Rust TIF）；随后原生PDF测试壳缺少 `pdf_writer` 直接依赖，E0432/E0433 |
| `node node_modules/typescript/bin/tsc --noEmit` | 0 | r2 独立类型检查通过（28.2s）；最终构建再次执行tsc通过 |
| `npm run build -- --configLoader runner --outDir work/build-cache/p13-textq/dist` | 0 | r2 构建通过（45.2s），保留既有大chunk及npm环境配置提示 |

旧测试明细见 [regressions.json](regressions.json)。失败的基线对照见 [baseline-regressions.json](baseline-regressions.json)：PDF字体测试实际运行基线组装模块仍报同一缺失导出；文字分组测试使用的产品 Rust 和测试壳生成脚本与基线树代码一致，因此其缺少依赖属于既有测试壳问题。r2 再次核对这三个相关文件，除 Git 检出的 CRLF 外与基线一致，原始/规范化哈希均见 [r2-input-audit.json](r2-input-audit.json)。未修改这些测试桩或新增依赖。

测试基础设施仅新增本任务缓存/证据目录的环境覆盖，P12分组夹具导航同步使用实际缓存路径，避免误读旧缓存入口；断言未放宽。最初一次导航仍指向旧缓存的失败日志保留在缓存，随后已在正确入口重跑到上述原生PDF编译失败处。

## 文件与未验证范围

产品改动仅 `src/core/partsTextColor.ts`、`partsTextSheet.ts`、`partsFontMatch.ts`、`partsAssembly.ts`。原有④组件已读取 `partsAssemblyTexts`，无需改组件。已有文件保持 CRLF；没有修改 `quickElementFingerprint`、梯度模块、Rust、Python、AGENTS.md 或用户夹具。

测试改动：`scripts/test-parts-text-color-real.mjs`、新增 `test-parts-text-quality.mjs`、`test-parts-text-quality-runtime.mjs`、`run-p13-textq-regressions.mjs`；缓存/复用支持位于 `scripts/qa/p13-text-harness.mjs`、`scripts/qa/p13-parts-runtime.mjs`、`scripts/p12-group-harness.mjs`、`scripts/test-parts-ocr-auto-runtime.mjs`。完整文件和哈希见 [source-hashes.json](source-hashes.json)。

本轮未运行真实 OCR/LaMa、真实付费生成、Photoshop GUI 或原生MOMO桌面；没有启动或重启MOMO。用户提供的 Claude 沙箱外复核结论为10个输入 truth 78/78、装饰字体14→0、气球保住、字色全对，本轮保留该部分代码，不冒充本轮亲自执行的模型验收。原生PDF最终文件与该旧测试余下阶段尚未通过，不能据输入/PSD检查宣称PDF原生验收成功。

## r2 根因、定向验证与规则边界

旧逻辑只保留内容行，没有考虑上层部件的不透明底板；按小框决胜也会在用户调序后留错归属。隐藏行还会压掉可见重复行。现在仅派生渲染时分开选择内容和归属，隐藏行独立保留，PSD/TIF 继续输出隐藏层。

全仓搜索确认 `partArea` 仅用于旧去重，已从实现和回归输入删除；`PART_TEXT_COLOR_MIN_ENRICHMENT` 仅有声明、无调用，已删除。`partsTextColor.ts` 其余具名常量仍用于取色或纯文字判断，保留。

`assemblyCacheKey → partsAssemblyFingerprint` 已包含 `partsAssemblyItems(job,true)` 的有序 ID、有效部件 ID 和 `partTextLayerId` 隐藏集合；前景与导出缓存继续依赖这个键，无需再增加重复状态。真实 `AssembleStep` 中使用 Alt ↑↓ 调序、部件眼睛与文字眼睛触发更新，检查旧缓存未命中、异步完成次数增加、实际 `<img>` 内容改变及新归属；不是只查导出接口。

最终不透明夹具的旧实现实测：完整行 101 个核心深色像素只见 46 个，缺失 55 个，后三个文字区段全丢；旧实现按新增断言退出 1（`work/build-cache/p13-textq/r2-runtime-red-final-fixture.log`）。修复后同夹具 101/101 可见，六个区段都完整，④面板与 PSD 回读仅一条「满199包邮」，归属 `B::text::inner-line`。正文的模型修补仍用桩。

补充九组顺序/等长/部件隐藏/单行隐藏/恢复场景，检查 PSD 文案、分组和隐藏标记；不修改输入草稿和重绘指纹。去字底板的深色残留仍为 0，无重叠任务的图层、PNG、PSD、SVG、ZIP、TIF Layr/PNG 输入及 PDF SVG 输入继续逐字节对照。真实④六次操作都未命中旧预览，异步完成次数1→7，实际图片每次改变；调序后归属外层且整行101/101可见。完整断言结果见 [text-quality-runtime.json](text-quality-runtime.json)，本轮命令/退出码见 [r2-checks.json](r2-checks.json)。

本轮更新的旧断言：`test-parts-text-quality` 的「等长留小部件、按原始顺序决胜」改成用户新规则「等长留最上层」，70% 边界和同部件/异文案保留断言不变；真实组件从固定展开外层改成检查实际归属的展开项，并明确断言唯一子层 ID 为内层 ID。为避免只看图层数据误过，新增整行逐核心像素与六个文字区段的完整性断言。没有修改取色、字体、纯文字、旧 PDF 或导出回归断言。

**仍保留的几何边界**：按本轮明确规则，隐藏最上层的单条文字时，该行不参加去重，其底板继续可见；下层恢复的行仍按原归属绘制，因此可被上层底板遮挡。本夹具实测 55 个核心像素被底板覆盖，取消隐藏后回到 101/101。回归独立按底板矩形计算覆盖墨迹，并逐像素核对覆盖数，未声称隐藏文字同时会隐藏底板，也未额外跨层提升不参与比较的行。若要求该状态下也整行可见，需要另行改变渲染归属规则。
