# P16-I 合并回归调查与交付

19 个点名检查中，最终 **12 项退出 0，6 项保留原断言并提交行为差异证据，1 项缺夹具需 Claude 主仓补跑**。TypeScript 与生产构建退出 **0**。相关离线脚本最终 32/32 退出 0，另加旧矢量基线四组退出 0、启航真实缓存两项通过。V 的旧产物审计另因缺 JSON/SVG 退出 1，见下文。

工作区 `G:/Project/momo-wt/p16-i`；HEAD 仍为 `7d4734e1f0b32a7f88902e5f398f431e37e1c7a9`；本任务差异基线为树 `698e4045279dce874384ff2f72b995333485cb81`。接手时 V/V2、T/T2、M/M2 的成果保留。本轮本人完成，没有 Agent、外部编码服务、另起 Codex CLI、提交或推送。未改 Rust 产品文件、AGENTS.md、依赖、账号或 Provider，未启动/重启 MOMO。

所有缓存、构建、浏览器 profile 和临时文件位于本工作区 G 盘，测试进程设置 `MOMO_QA_PORT=1690`，独立诊断使用 1693/1694。Rust 测试编译产物固定在 `src-tauri/target`。没有整套回归、真实 GPU/ComfyUI、真实 OCR/LaMa 或付费请求。

机器汇总：[summary.json](summary.json)；命令、退出码与日志路径：[runs.json](runs.json)；本轮文件列表：[changed-files.txt](changed-files.txt)。文件列表按指定树与磁盘文本比较，忽略 Git blob 与 Windows checkout 的换行表示差异，包含三个新模块，不把原有未跟踪文件计为本轮改动。

## 19 项逐项结果

命令均为 `node scripts/<测试名>.mjs`，使用上述 G 盘环境。修复前是本工作区实际运行结果；D 的有效三次运行在补齐与调度器一致的 `pdftotext` PATH 后记录。

| 类别 | 测试 | 修复前退出码 | 最终退出码 | 结论 |
|---|---|---:|---:|---|
| A | test-parts-mask | 1 | 1 | modelKey 打包已修；运行到缺 T6 真实夹具，需主仓补跑 |
| A | test-parts-redraw-background | 1 | 0 | 52 组 |
| A | test-parts-comfy-engine | 1 | 0 | 19 组，Comfy 为隔离桩 |
| A | test-parts-recognition-runtime | 1 | 0 | 27 项 |
| A | test-parts-cross-origin | 1 | 1 | 打包已修；16/17，T 的 OCR 2→4，原计数断言保留 |
| A | test-quick-elements-runtime | 1 | 0 | 主流程 67 项及文字、TIFF、识别子测试通过 |
| A | test-vector-rebuild-ui-actions | 1 | 0 | 24/24 |
| A | test-vector-stage-ui | 1 | 0 | 5/5 |
| A | test-vector-reference-projective-integration-ui | 1 | 0 | 初跑缺协议前置产物；补生成后旧桩实际复现 flattenCard 缺导出，最终 6 项通过 |
| A | test-parts-export | 1 | 0 | 35 组 |
| B | test-vector-structure-optimize-real | 1 | 1 | 秋日唯一失败为优化耗时占比，保留 25% 门槛 |
| B | test-vector-structured-gradient-real | 1 | 1 | 锚点 5207 超原预算 4476；其余内容门通过 |
| B | test-vector-hotspots | 1 | 1 | 48 个 stacked 绘制源新增 layering 元数据，完整对象比较失配 |
| B | test-vector-stacked-source-ui | 1 | 0 | 冷目录生成真实 sofa 产物，调度器环境通过 |
| B | test-p13-integration-runtime | 1 | 1 | 4/5；去字请求 12 与旧断言 6 不符 |
| C | test-parts-redraw-parallel-runtime | 1 | 1 | 大残字局部模型去字未清零，候选不自动采用，旧 clean=true 失配 |
| C | test-parts-assembly-cache-runtime | 1 | 0 | 固定历史对照，原缓存、工作帧和交互断言全部通过 |
| D | test-parts-text-groups | 1 / 1 / 1 | 0 / 0 / 0 | ExtGState 字典顺序归一化后三连通过 |
| B | test-vector-structure-optimize-ui | 主仓未执行；本地 13 | 0 | 初次独立运行路径失配；使用同次 optimize-real 生成的真实候选后通过 |

正式日志在 `logs/before-*`、`logs/final-*`、`logs/after-b-*`、`logs/after-test-vector-stacked-source-ui.log`、`logs/d4-*` 至 `logs/d9-*`。最初 D 三次因测试进程 PATH 缺 pdftotext 而退出 1（d1–d3），没有将这三次当成 PDF 合同结论。

## A：依赖整理，产品行为保持

- 新增 `src/core/modelKeys.ts`，原样移入 modelKey / splitModelKey；settingsStore 同名 re-export，core 内所有静态和动态使用方从纯模块取得键函数。
- 新增 `src/core/modelCards.ts`，flattenModelCard 只消费服务商卡片、角色、模型名与显式本地模型快照。settingsStore 的 flattenCard 保持原有 API，供应当前本地注册表快照；false 覆盖、GGUF 自动能力、Grsai 图片路由均保留。
- 新增 `src/core/partsTextLayout.ts`，原样承接文字状态、派生缓存、放置矩阵与原生文字排版。partsText 同名 re-export；partsAssembly 直接引用排版模块。

**Channel / Resource 的新增链路**：partsAssembly → partsText → partsTextRepair → imageGeneration → services/imageGen → services/http → settingsStore → localAsrStore（Channel），以及 settingsStore → persist → plugin-store（Resource）；绘画适配器还可带入 codexBridge 的 Channel。partsText 新增的 partsComfyEngine 引用同样会拉入持久化边界。导出只需文字排版，改用 partsTextLayout 后退出这些模型执行入口。没有给 parts-export 的 Tauri 桩添加 Channel / Resource；原 35 组导出检查直接通过。

ModelPicker 使用 store 解析当前模型与本地能力，其产品文件不在本任务 A 类允许修改范围内，保留该边界。在两个隔离 UI 宿主中补上 flattenCard re-export，实际转到真实的纯 flattenModelCard；第三个 stage-ui 复用同一宿主。没有复制另一份能力判断。projective 的自定义 namespace 补 resolveDir，旧脚本与已生成协议夹具实际复现缺导出的日志为 [projective-stub-red.log](projective-stub-red.log)。

[同步依赖核对](dependency-audit.json) 检查了真实 TypeScript import/export：**没有新增或扩大的同步模块环**；三个抽离模块均不含同步 store 依赖，排版不加载模型去字。命令 `node docs/qa/p16/i/dependency-audit.mjs` 退出 0。图片字节读取的原有按需资产加载保持。

界面产品文件没有修改：此次只整理依赖与测试环境，不增加产品行为或入口。保留真实组件三主题与窄窗口验证：[矢量浅色](ui/vector-ui-light.png)、[深色](ui/vector-ui-dark.png)、[黑色](ui/vector-ui-black.png)、[800px](ui/vector-ui-narrow.png)；[模型浅色](ui/models-light.png)、[深色](ui/models-dark.png)、[黑色](ui/models-black.png)、[720px](ui/models-light-narrow.png)。页面错误与外部请求为 0。

## 已修的测试环境问题

**stacked-source-ui**：过去直接向本次 MOMO_QA_CACHE 请求 sofa-after-stacked.json，冷目录不存在时 Vite 返回 index.html，才出现 JSON 解析到 `<`。脚本现在在缺产物时，用真实 sofa-src.png 与原选项生成一次结果，再运行原 UI 断言；使用集成 Vite 包装器以继承调度器环境。保留 10.448% 警示、保存回开、优化切换、三主题和 800px 检查，最终退出 0。

**assembly-cache-runtime**：历史坏版本用 `git show HEAD` 获取，HEAD 已前移为修过问题的版本。修复前历史对照得到 beforeTasks=11、afterTasks=16、boxes=10、errors=[]，触发“旧故障须重现”的断言。按该测试最初加入的 P11 提交核对，真正的前置历史版本为 P10 `780fb66`；现在固定它，并支持 MOMO_QA_ASSEMBLY_BASELINE_REF。修复后历史对照 boxes=0、显示要求已变化，原失败控制恢复；当前版本所有缓存及交互断言仍通过。共用缓存目录同时改为尊重 MOMO_QA_CACHE，断言不变。

**原生测试落点**：p12-native-pdf / p13-pdf-native 尊重显式 CARGO_TARGET_DIR；直接 rustc 的 TIFF 测试可执行文件也放在那里。本轮是 `G:/Project/momo-wt/p16-i/src-tauri/target`，没有改 Rust 或 `.cargo/config.toml`。

**D：PDF 字典顺序**：d4/d5/d6 全部在原第 44 行失败。三组输入 SVG 字节相同；PDF 各 17 个对象，差异都只有对象 1 内 `/ExtGState` 的 gs0/gs1 条目顺序。三组原尺寸回渲均 **0 个通道差、最大差 0**。原规范化器只排 XObject，没有排同类的 ExtGState。

在原规范化器中增加同样严格的 ExtGState 名称/引用行排序，保留全部键值、对象字节、压缩流、xref 和 trailer 比较。新增回归实际先失败、再通过；修改资源绑定、修改资源名字、损坏 xref 仍拒绝。原断言保持，d7/d8/d9 三次退出 0。证据：[诊断 JSON](pdf-diagnostic.json)、[回渲对照：当前 / 基线 / 差值](pdf-current-baseline-difference.png)、[固定失败 PDF 对](fixtures/pdf-order/d4/)、[回归脚本](pdf-order-regression.mjs)、[red](pdf-order-red.log)、[green](pdf-order-green.log)。

## 六项保留差异，交 Claude 判断

以下均未修改对应预算、计数断言或固定期望，也未改 V/T 的绘制和去字逻辑。

### 1. test-vector-structure-optimize-real

启航全部门通过。秋日对象、锚点、MAE、标题保留、两行独立对象与部件、日字孔、冷/热局部重拟合、SVG audit 均通过；唯一失败是优化耗时占比 ≤25%。

| 指标 | P16 前 7d4734e，本轮实测 | 合并后修复前实测 | 本轮最终复跑 |
|---|---:|---:|---:|
| 对象 | 37 | 37 | 37 |
| 锚点 | 2018 | 2174 | 2174 |
| 优化耗时 ms | 5108.34 | 6745.57 | 6575.57 |
| 总耗时 ms | 20334.51 | 24214.01 | 23346.56 |
| 优化占比 | 25.122% | 27.858% | 28.165% |

这次旧树也略超 25%，所以不能把整个时间门失败都归因于合并。V 保留真实内边界后锚点增加，与已接受的秋日 2174 和 V2 的 SVG SHA 完全一致；优化成本增加与此相符，尚无逐函数剖析证明全部时间差的成因。按“接受的几何变化及原时间门临界波动”提交，不自行放宽门槛。

四倍同位置裁片，每张均 **原图 | P16 前 | 合并后**：[日字](autumn-auto-title-4x.png)、[枝干](autumn-auto-branches-4x.png)、[花](autumn-auto-flower-4x.png)。

### 2. test-vector-structured-gradient-real

优化 off，真实秋日：对象 **125→125**，锚点 **4406→5207**，MAE **9.7123→9.7400**；预算仍为 **4476**。最终复跑除锚点外，标题/枝干深色保留与局部 MAE、总 MAE、耗时、大片渐变覆盖、对象、日字内腔等门均通过。V 的叠放边界及拟合偏置改变使完整路径更复杂，未发现本轮 A 整理改变其输出。

四倍裁片同为 **原图 | P16 前 | 合并后**：[日字](autumn-off-title-4x.png)、[枝干](autumn-off-branches-4x.png)、[花](autumn-off-flower-4x.png)。[测量、坐标与 SHA](vector-comparison.json)，[原图与四份完整 SVG](fixtures/)。两版原有的色彩近似仍存在，裁片不作为全图保真通过的声明。

### 3. test-vector-hotspots

保留原随机种子与全部循环的独立诊断：**6737 次比较相同，48 次失配全部为 stacked**。48 次都只多出 DrawingSource 的 **layering：缺省→`stacked`**；该矩阵里的几何、数量、顺序和其他字段相同。cutout、连通遍历、轮廓、骨架、距离、归属与层序均相同。

这个字段由 V 引入，用于顶面按叠放解释拟合偏置，正是保留可见描边所需的上下文；旧测试按整个源对象比较，首先就会被该字段阻断。没有改原测试来忽略它。[逐项诊断](hotspots-diagnostic.json)，[首例 13×15 的原像素 / 旧源 / 新源四倍图](hotspots-first-source-4x.png)。该例画面相同，与只变元数据一致；真实全管线差异见上面的秋日裁片。

### 4–5. test-p13-integration-runtime / test-parts-redraw-parallel-runtime

用同一离线模型、本地服务桩，分别读取 7d4734e 与合并后的产品运行六件：

| 检查 | 旧流程 | 新流程 |
|---|---:|---:|
| 模型请求 / 用量记录 | 6 / 6 | 12 / 12 |
| OCR 调用 | 12 | 12 |
| LaMa 调用 | 12（含预处理） | 0 |
| 全部候选自动采用 | true | false |
| 模型槽被占用时的 LaMa 预处理次数 | 3 | 0 |
| 占槽期间模型请求 | 0 | 0 |

新残字蒙版覆盖 **6.5556% >4%**，每件走一次已选模型局部去字，`extraCalls=1`，没有自动第二次重试。原模型桩没有实现局部去字，复检仍返回 Known，因而候选不采用。P13 集成的其他四组通过，失败组先撞到 12≠6；并行脚本先撞到 clean=false，后面的 LaMa 预处理计数也属于旧流程。模型峰值仍为 3，本地上限仍为 2。

这与 T 已接受的“标注图、不做 LaMa 预底板、大残字额外一次同模型、未清零不采用”一致。[全部诊断及提示](text-flow-diagnostic.json)、[同位置四倍图](text-flow-original-old-new-4x.png)。图为确定性桩的原高清件 / 旧流程采用结果 / 新流程保留结果，不是实际模型质量证据。

### 6. test-parts-cross-origin 的后续差异

modelKey 修复后 16/17；唯一失败从打包变成 OCR 数 **4≠2**。旧树实测两次黑白衬底扫描后在本地环境预检失败，新流程先按当前件重新定位残字，再进入无模型上下文的免费候选分支，多两次黑白衬底扫描。四条 OCR 输入 SHA 为 A/B/A/B，文字和跨源像素检查保持。新状态可见提示“大面积残字，请用模型局部去字；未自动调用计费模型”，extraCalls=0，覆盖 49%。

[旧树与新树的追踪](cross-origin-diagnostic.json)。这项归入 T 流程差异待 Claude 审阅，保留 2 次原断言。曾尝试复用初次 OCR，令另一个已有文字测试从 6 次变成 4 次；该额外优化已撤回，最终文字运行时仍按原合同通过。尝试的失败日志保留在 [ocr-reuse-reverted.log](ocr-reuse-reverted.log)。

## 相关回归与构建

下面的每条最终退出码均为 **0**，各项命令和日志见 `runs-related.json`。同一补丁的共享项只计一次。

| 来源 | 实际运行 |
|---|---|
| V / V2 基础 8 项 | test-vector-stacked-source（12/12）、test-vector-structured-unit（36/36）、test-vector-structured-gradient（20/20）、test-vector-structure-optimize（17/17）、test-vector-structure-optimize-fallback（9/9）、test-vector-structured-stage-cache --unit、test-vector-structured-parallel-fit、test-vector-structure-optimize-off-baseline |
| T / T2 17 项 | 三个 test-parts-text-repair-*；test-parts-text-sheet、test-parts-text-vector、test-parts-text-sheet-runtime、test-parts-text-vector-runtime、test-parts-text-color、test-parts-text-dedup、test-parts-text-only、test-parts-text-quality、test-parts-merge-text、test-parts-text-refresh-runtime、test-parts-text-color-real、test-parts-text-quality-runtime、test-parts-ocr-auto-runtime；p13-redraw-bench --dry-run |
| M / M2 7 项，另复用 T 的 text-sheet | test-chat-vision（15/15）、test-chat-vision-ui（7/7）、test-codex-default-toggle（20/20）、test-provider-routing（16/16）、test-agent-routing（28/28）、test-image-request-compat（19/19）、test-poster-pipeline |

另运行 `p16-v-baselines`：退出 0，四组旧基线中 cutout 的 svg/plan/parts/metrics 逐字节相同。V 接受的 stacked 固定 SHA 由原 off-baseline 测试严格通过。

真实缓存 `MOMO_QA_FIXTURE=启航 node scripts/test-vector-structured-stage-cache.mjs`：退出 **0**，容差和结构优化共 **2 项**；增量/整跑、A→B→A 的 svg/plan/parts/metrics 全部逐字节一致，完整命中，SKIP=0。实测容差 warm/cold **7.75/30.68s**，优化设置 warm/cold **6.59/30.87s**。[原始报告](../../../../work/build-cache/p16-i/final/test-vector-structured-stage-cache/evidence/stage-cache-启航.json)。没有将这两项当成完整 34 项矩阵。

`npm run build -- --configLoader runner --outDir work/build-cache/p16-i/dist` 最终退出 **0**，含 tsc。[最终日志](logs/final-build-build.log)。首次构建发现一个仍使用的 PosterMatrix 类型导入被移除，退出 2；补回类型导入后重跑通过，[首次日志](build-type-import-red.log)。构建保留原动态/静态导入及大分块提示。`git diff --check`、依赖环检查、PDF 顺序正反回归退出 0。

## 缺失、未做与主仓补验

- **test-parts-mask**：缺 `work/build-cache/real-run/t6/notext-p02.png`，最终退出 1。此前形状、后处理/恢复和已复制真实重绘夹具已经执行；缺失点之后的断言没有执行，不能标整项通过。需 Claude 主仓补跑。
- **p16-v-audit**：实际尝试后退出 1，缺本次 cache 中的 `palette-after-stacked.json`；后续还依赖 V 的 14 份 JSON/SVG 和 `work/build-cache/p16-v/*-before-cutout.json`。本工作区只有复制的原图与少数 SVG，未复制这些历史产物。需 Claude 用主仓已有 V/V2 产物补跑；没有生成替代夹具冒充旧证据。
- 真实 OCR/LaMa 的 p12-text-real-e2e、p13-multisample、p13-redraw-bench 实推理需 Claude 主仓或沙箱外补验。本轮 bench 只有 dry-run。
- 未重做 V2 七图 21 次性能实验和完整 34 项真实缓存矩阵；本轮没有修改绘制算法，完成的是上述直接相关单测、点名两项真实输出、真实 sofa UI、启航两项缓存合同及四组旧基线。
- 整套回归、visual-scan 重定基线、真实 GPU/ComfyUI/付费模型、原生 MOMO 手感、Photoshop/Illustrator/Acrobat GUI 均未运行。

主仓整套回归仍由 Claude 负责；六项未通过的预算/断言需按本文证据决定，当前工作区保持原标准。证据目录约 5 MiB，低于 20 MiB；缓存和构建保留在 G 盘供复核，共享 node_modules 未安装、修改或删除。

## I2：按已接受的 P16 契约更新三个测试

本轮差异基线为树 `93d8fc260c50057fd4b5c810bc2396ff1e95e4a8`。只改三个点名测试、它们的 `p13-speed-harness.mjs` 和新增的专用 `qa/p16-i2-redraw-harness.mjs`，以及本目录。本人直接完成，无 Agent、外部编码服务、另起 Codex CLI、提交或推送。未找到适用的 `CLAUDE.md` 或独立 `p16-common.md`，通用约定按任务消息执行。

相对接手时 **1963 个文件**的 SHA-256 核对，产品代码和已有其他修改均保持；Claude 负责的 `test-vector-structure-optimize-real.mjs`、`test-vector-structured-gradient-real.mjs`、`test-parts-cross-origin.mjs` 三文件逐字节未改。[范围核对](i2/scope.json)。界面无变化：本次只更新离线测试契约。五个 mjs 均保持 CRLF，未改 `.cargo/config.toml`、依赖或用户数据。

`test-vector-hotspots` 只根据 `layering` 调用输入，为旧参照实现补上 stacked 绘制源元数据；完整 `deepEqual` 仍比较该字段、几何、数量、顺序及所有其他字段。随机种子、循环和其余检查不变，**6785 次比较通过**。代码注明「P16 叠放修复新增 DrawingSource.layering，Claude 2026-11-08 接受」。

两个运行时测试主场景采用与 T2 相同的方法：模型桩只从实际收到的图1与图2的逐像素差恢复红色标注连通区域，取区域外圈的各通道中值填充，只改变标注像素；不读取产品蒙版、OCR 输出或样本坐标。OCR 桩按返回图片的实际黑色字形像素判定残字。另对产品最终底板独立核验图1原像素、框外全部 RGBA 通道和实际文字像素变化。

干净模型返回值直接成为 `result.src/rawSrc`、残字为空、无复检错误，记为 `directModelAccepted=true`；不伪造不存在的 LaMa 候选或 `candidate.adopted`。保留「不听话模型」六件用例，两次都返回带字图1；每件只追加一次同模型原生蒙版去字，候选保留但不采用。再对相同结果自动处理两轮，请求和用量不增加。

两份运行时测试各自实测相同：

| 场景（每组6件） | 模型请求 / 用量 / 计费图片 | OCR / LaMa | 每件额外模型 | 自动采用 | 每件改变像素 | 框外改变 / 最大通道差 |
| --- | ---: | ---: | ---: | --- | ---: | ---: |
| 听话模型 | 6 / 6 / 6 | 6 / 0 | 0 | 是，直接采用 | 429 | 0 / 0 |
| 不听话模型 | 12 / 12 / 12 | 12 / 0 | 1 | 否 | 0 | 0 / 0 |

两场景模型峰值均 **3**、本地峰值均 **2**。残字蒙版覆盖 **6.5556% >4%**。占槽用例保持上限1并预先占满模型槽，三件都完成裁片/标注并进入「等待模型 3 件」时，模型请求、LaMa、OCR 均为 **0**；释放后3次请求/3条用量且全部完成。测试已注明：P16 重绘前不再做 LaMa 预处理，旧预处理计数应为0。

其他检查保留：乱序归属、限制并发、重开原任务、切画布后继续、失败隔离、取消时限与停发排队请求、已完成百分比和迟到写回保护，以及另外四组集成交互。耗时仍完整检查四个阶段；主场景 `removeTextMs=0`，不听话场景继续要求 `checkMs/removeTextMs>0`。

### I2 独立运行退出码

所有测试均独立 Node 进程逐个执行，QA端口1695；诊断端口1696。TEMP/TMP/TMPDIR、缓存和浏览器临时资料全部在本工作区 `work/build-cache/p16-i2/`。命令均为 `node scripts/<测试名>.mjs`，bench 加 `--dry-run`。

| 目标测试 | 修改前 | 最终 |
| --- | ---: | ---: |
| `test-vector-hotspots` | 1 | 0（6785次） |
| `test-p13-integration-runtime` | 1 | 0（5组，含两种模型用例） |
| `test-parts-redraw-parallel-runtime` | 1 | 0（原检查及新增不听话用例） |

上一轮「相关回归」选取下列13项重跑，**每项退出码均为0**。T直接覆盖共用的 `p13-speed-harness`、`qa/p13-text-harness`、`qa/p13-parts-runtime`；V补验共用绘制源与旧基线边界；M补验实际选模和隔离 UI 的加载边界。

| 来源 | 重跑项（各退出0） |
| --- | --- |
| V（4项） | `test-vector-stacked-source`（12/12）、`test-vector-structured-unit`（36/36）、`test-vector-structured-gradient`（20/20）、`test-vector-structure-optimize-off-baseline`（cutout旧树/stacked固定SHA各两组） |
| T（7项） | `test-parts-text-repair-runtime`、`test-parts-text-repair-quality`、`test-parts-text-repair-integration`、`test-parts-text-only`、`test-parts-text-refresh-runtime`、`test-parts-ocr-auto-runtime`、`p13-redraw-bench --dry-run` |
| M（2项） | `test-chat-vision`（15/15）、`test-chat-vision-ui`（7/7） |

五个修改/新增 mjs 的 `node --check` 全部退出0；`git diff --check` 退出0。[汇总 JSON](i2/summary.json)、[全部命令/退出码/日志](i2/runs.json)、[语法与格式检查](i2/checks.json)。目标运行时最终证据分别在 [parallel-runtime.json](i2/final-reviewed/test-parts-redraw-parallel-runtime/parallel-runtime.json) 和 [integration.json](i2/final-reviewed/test-p13-integration-runtime/integration.json)。中途失败与修改前日志均保留，未用它们宣称通过。

本轮没有运行整套回归、前端生产构建、Rust编译、真实 OCR/LaMa 推理、真实 GPU/ComfyUI、真实付费模型或原生 MOMO/Photoshop/Illustrator/Acrobat GUI。上述去字数量和像素指标属于确定性模型与本地服务桩，不是真实模型质量或性能验收。主仓原有未通过项不在本轮修复范围。

已保存证据后检查本轮 `work/build-cache/p16-i2`：目标确在本工作区，无链接点、无 scripts/src/tools 引用，共 **85578241 字节（约81.6 MiB）**。自动审批在删除命令执行前拒绝，原因为 `blocked by policy`；未换命令或工具绕过。缓存保留，释放0字节；node_modules前后均26项。[清理记录](i2/cleanup.json)。含上一轮的整个 I 证据目录约8.9 MiB，低于20 MiB。

## I3：修复模块拆分后的测试边界与时序，逐项扫描拆件测试

本轮以树 `8f2b74609a74c5d5e1a3922221536c253808f2a7` 为差异基线。本人在当前工作区直接完成，没有调用其他 Agent、外部编码服务或另起 Codex CLI，没有提交或推送。项目内未找到适用的 CLAUDE.md 或独立 p16-common.md，通用约定按任务消息执行。

只修改下列七个脚本，另在本目录保存 I3 记录：`scripts/test-parts-pdf-font-fallback.mjs`、`test-parts-assemble.mjs`、`test-quick-elements.mjs`、`test-parts-fingerprint.mjs`、`test-parts-redraw-parallel-runtime.mjs`、`p13-speed-harness.mjs`、`p11-runtime-harness.mjs`。相对接手快照核验 1897 个文件，产品源码、Rust、三个禁改测试和使用说明均保持；七个脚本保留 CRLF。没有改依赖或 .cargo/config.toml。[范围、SHA、语法和原断言核对](i3/scope.json)。界面无变化：此次只修离线测试环境。

### 根因与修复

- **PDF fallback**：组装已经直接依赖 partsTextLayout，旧桩仍拦 partsText，因而真实排版模块读到了缺 imageCanvas/canvasPng 的像素桩。将准备/排版边界的桩精确移到 partsTextLayout，仍执行真实 PDF 导出控制流及原断言；没有伪造像素导出，也未改产品 import。
- **assemble / quick-elements**：实际是“组装的全部直接依赖均被拦截”，新排版模块不在旧导出清单中，被替换为空模块，并非模块名前缀正则。补齐完整模块名，并将 resolver 限为桩清单中的精确键，未知模块不再被无条件替换为空模块。
- **fingerprint**：依赖扫描把合法的 partsTextLayout.partTextState 列成抛错桩。让排版状态函数保持真实实现，并继续扫描排版模块的像素/字体/渲染依赖，保持抛错守门。分别只在测试构建输入中注入 imagePng 与 imageCanvas 违规调用，均实际退出 1，命中“纯函数意外调用”；未改产品文件。[两个负向探针](i3/guard.json)，[探针脚本](i3/guard-probe.mjs)。
- **redraw 时序**：原 late 用例固定等 60ms，慢预处理时尚未发出请求。现改为有界等待实际模型请求出现后才改 revision/文案，切画布用例也先观察到请求。请求数、并发、取消、计费、迟到结果不得写回新稿等原断言均保留。对修改脚本的 assert 调用做 AST 比对，原条件、期望和阈值保持。
- **扫描发现的另一处环境故障**：P11 宿主已尊重 MOMO_QA_CACHE，但 goto 仍硬编码旧 p11-w4 路径；export-nocanvas 因此载入应用首页，出现未预期 window IPC 并超时。改为当前生成 index.html 的相对 URL。免画布导出与缓存测试均在修正后独立重跑成功，避免使用旧目录残留的夹具。

### 六项与延迟复现

四项桩错误在本地修改前均实际退出 1；默认独跑的 redraw 原版退出 0。给真实 partTextReference 入口增加 **250ms** 测试延迟、保留其原实现与取消信号，固定 60ms 旧等待实际失败：requests=usage=0。改成观察请求后，同样延迟 **连续五次退出 0**；改稿时已有 1–2 个在途请求，之后新稿 results 始终为 0，用量逐次等于实际请求。原设计会保留已返回的付费原始素材，此项未改。[五次实测](i3/timing-stress.json)、[失败日志](i3/logs/timing-red-test-parts-redraw-parallel-runtime.log)。默认环境没有注入延迟。

| 点名目标（独立进程） | 最终退出码 |
| --- | ---: |
| `test-parts-pdf-font-fallback` | 0 |
| `test-parts-pdf-font-fallback --native` | 0 |
| `test-parts-assemble` | 0 |
| `test-quick-elements` | 0 |
| `test-parts-fingerprint` | 0 |
| `test-parts-redraw-parallel-runtime` | 0 |

native 还实际执行 Rust 转换：第一次真实缺字、第二次换 SimSun 成功，pdftotext 可检索“限定美好”，原 job 不变。[原生证据](i3/final/test-parts-pdf-font-fallback-native/native-results.json)。这里只是 PDF 转换测试，没有启动原生 MOMO。

### 全部拆件/快速拆件脚本结果

共发现 **67** 个匹配脚本，**61 个叶子逐个独立 Node 进程执行**：最终 **57 项退出 0、4 项退出 1**。六个旧总控由项目 [suiteOnly 策略](../../../../scripts/qa/p13-integ-policy.mjs) 明确排除；它们含 AppData/Python/默认构建或重复整套调度，本轮列出但未启动，相关叶子已逐项执行。未将总控未执行算作通过。[完整汇总](i3/summary.json)、[扫描原始记录](i3/sweep.json)、[最终补验](i3/extra.json)。

命令为 `node scripts/<名称>.mjs`；native 加 `--native`。QA 主端口1695，所有新缓存、TEMP/TMP/TMPDIR、浏览器临时资料和构建均在本工作区 G 盘；Rust 验收壳只使用本 worktree 的 src-tauri/target。Vite 通过既有包装器使用 runner 配置加载和规定的 watch.ignored。扫描中出现的历史失败没有调低门槛或生成当前版本冒充旧基线。

| 测试名 | 最终退出码 | 结果或未通过原因 |
| --- | ---: | --- |
| `test-parts-assemble.mjs` | 0 | 通过；[日志](i3/logs/exact-stubs-test-parts-assemble.log) |
| `test-parts-assembly-cache-runtime.mjs` | 0 | 通过；[日志](i3/logs/extra-test-parts-assembly-cache-runtime.log) |
| `test-parts-box-lock-runtime.mjs` | 0 | 通过；[日志](i3/logs/sweep-test-parts-box-lock-runtime.log) |
| `test-parts-clean.mjs` | 1 | 缺 P9b 冻结历史源码 partsClean.ts；需 Claude 主仓补跑；[日志](i3/logs/sweep-test-parts-clean.log) |
| `test-parts-comfy-engine.mjs` | 0 | 通过；[日志](i3/logs/sweep-test-parts-comfy-engine.log) |
| `test-parts-comfy-runtime.mjs` | 0 | 通过；[日志](i3/logs/sweep-test-parts-comfy-runtime.log) |
| `test-parts-core-perf-runtime.mjs` | 1 | 缺冻结 core-perf-before.json；未生成当前版本冒充旧基线，需 Claude 主仓补跑；[日志](i3/logs/sweep-test-parts-core-perf-runtime.log) |
| `test-parts-cross-origin.mjs` | 1 | 16/17，原 OCR 计数 4≠2；本任务禁止修改，需 Claude 主仓补跑其已修版本；[日志](i3/logs/sweep-test-parts-cross-origin.log) |
| `test-parts-description-stale.mjs` | 0 | 通过；[日志](i3/logs/sweep-test-parts-description-stale.log) |
| `test-parts-detect.mjs` | 0 | 通过；[日志](i3/logs/sweep-test-parts-detect.log) |
| `test-parts-export-nocanvas.mjs` | 0 | 通过；[日志](i3/logs/extra-test-parts-export-nocanvas.log) |
| `test-parts-export.mjs` | 0 | 通过；[日志](i3/logs/sweep-test-parts-export.log) |
| `test-parts-fingerprint.mjs` | 0 | 通过；[日志](i3/logs/exact-stubs-test-parts-fingerprint.log) |
| `test-parts-font-files.mjs` | 0 | 通过；[日志](i3/logs/sweep-test-parts-font-files.log) |
| `test-parts-font-latin.mjs` | 0 | 通过；[日志](i3/logs/sweep-test-parts-font-latin.log) |
| `test-parts-font-match-runtime.mjs` | 0 | 通过；[日志](i3/logs/sweep-test-parts-font-match-runtime.log) |
| `test-parts-font-match.mjs` | 0 | 通过；[日志](i3/logs/sweep-test-parts-font-match.log) |
| `test-parts-layer-groups-runtime.mjs` | 0 | 通过；[日志](i3/logs/sweep-test-parts-layer-groups-runtime.log) |
| `test-parts-mask-runtime.mjs` | 0 | 通过；[日志](i3/logs/sweep-test-parts-mask-runtime.log) |
| `test-parts-mask.mjs` | 1 | 缺 real-run/t6/notext-p02.png；需 Claude 主仓补跑；[日志](i3/logs/sweep-test-parts-mask.log) |
| `test-parts-merge-font-order.mjs` | 0 | 通过；[日志](i3/logs/sweep-test-parts-merge-font-order.log) |
| `test-parts-merge-text.mjs` | 0 | 通过；[日志](i3/logs/sweep-test-parts-merge-text.log) |
| `test-parts-nomask-fill.mjs` | 0 | 通过；[日志](i3/logs/sweep-test-parts-nomask-fill.log) |
| `test-parts-ocr-auto-runtime.mjs` | 0 | 通过；[日志](i3/logs/sweep-test-parts-ocr-auto-runtime.log) |
| `test-parts-p11-regression.mjs` | — | 旧总控读取外部工作区与 AppData；逐叶子执行；按项目 suiteOnly 策略未启动总控 |
| `test-parts-p5b-suite.mjs` | — | 旧总控含 Python/默认构建；逐叶子执行；按项目 suiteOnly 策略未启动总控 |
| `test-parts-p6b-suite.mjs` | — | 旧总控含 Python/默认构建；逐叶子执行；按项目 suiteOnly 策略未启动总控 |
| `test-parts-p6c-suite.mjs` | — | 旧总控含默认构建；逐叶子执行；按项目 suiteOnly 策略未启动总控 |
| `test-parts-p9a-runtime.mjs` | 0 | 通过；[日志](i3/logs/sweep-test-parts-p9a-runtime.log) |
| `test-parts-panel-perf-runtime.mjs` | 0 | 通过；[日志](i3/logs/sweep-test-parts-panel-perf-runtime.log) |
| `test-parts-pdf-font-fallback.mjs` | 0 | 通过；[日志](i3/logs/sweep-test-parts-pdf-font-fallback.log) |
| `test-parts-pdf-layers.mjs` | 0 | 通过；[日志](i3/logs/sweep-test-parts-pdf-layers.log) |
| `test-parts-perf-real-runtime.mjs` | 0 | 通过；[日志](i3/logs/sweep-test-parts-perf-real-runtime.log) |
| `test-parts-perf-runtime.mjs` | 0 | 通过；[日志](i3/logs/sweep-test-parts-perf-runtime.log) |
| `test-parts-pixel-worker.mjs` | 0 | 通过；[日志](i3/logs/sweep-test-parts-pixel-worker.log) |
| `test-parts-planar-link-runtime.mjs` | 0 | 通过；[日志](i3/logs/sweep-test-parts-planar-link-runtime.log) |
| `test-parts-popover-runtime.mjs` | 0 | 通过；[日志](i3/logs/sweep-test-parts-popover-runtime.log) |
| `test-parts-ready-compat.mjs` | 0 | 通过；[日志](i3/logs/sweep-test-parts-ready-compat.log) |
| `test-parts-recognition-model-runtime.mjs` | 0 | 通过；[日志](i3/logs/sweep-test-parts-recognition-model-runtime.log) |
| `test-parts-recognition-runtime.mjs` | 0 | 通过；[日志](i3/logs/sweep-test-parts-recognition-runtime.log) |
| `test-parts-redraw-background.mjs` | 0 | 通过；[日志](i3/logs/sweep-test-parts-redraw-background.log) |
| `test-parts-redraw-parallel-runtime.mjs` | 0 | 通过；[日志](i3/logs/sweep-test-parts-redraw-parallel-runtime.log) |
| `test-parts-rendered-cache-runtime.mjs` | 0 | 通过；[日志](i3/logs/sweep-test-parts-rendered-cache-runtime.log) |
| `test-parts-selection-regressions.mjs` | — | 旧总控含 AppData Python；逐叶子执行；按项目 suiteOnly 策略未启动总控 |
| `test-parts-selection-runtime.mjs` | 0 | 通过；[日志](i3/logs/sweep-test-parts-selection-runtime.log) |
| `test-parts-svg-text-runtime.mjs` | 0 | 通过；[日志](i3/logs/sweep-test-parts-svg-text-runtime.log) |
| `test-parts-text-color-real.mjs` | 0 | 通过；[日志](i3/logs/sweep-test-parts-text-color-real.log) |
| `test-parts-text-color.mjs` | 0 | 通过；[日志](i3/logs/sweep-test-parts-text-color.log) |
| `test-parts-text-dedup.mjs` | 0 | 通过；[日志](i3/logs/sweep-test-parts-text-dedup.log) |
| `test-parts-text-groups.mjs` | 0 | 通过；[日志](i3/logs/sweep-test-parts-text-groups.log) |
| `test-parts-text-only.mjs` | 0 | 通过；[日志](i3/logs/sweep-test-parts-text-only.log) |
| `test-parts-text-quality-runtime.mjs` | 0 | 通过；[日志](i3/logs/sweep-test-parts-text-quality-runtime.log) |
| `test-parts-text-quality.mjs` | 0 | 通过；[日志](i3/logs/sweep-test-parts-text-quality.log) |
| `test-parts-text-refresh-runtime.mjs` | 0 | 通过；[日志](i3/logs/sweep-test-parts-text-refresh-runtime.log) |
| `test-parts-text-repair-integration.mjs` | 0 | 通过；[日志](i3/logs/sweep-test-parts-text-repair-integration.log) |
| `test-parts-text-repair-quality.mjs` | 0 | 通过；[日志](i3/logs/sweep-test-parts-text-repair-quality.log) |
| `test-parts-text-repair-runtime.mjs` | 0 | 通过；[日志](i3/logs/sweep-test-parts-text-repair-runtime.log) |
| `test-parts-text-sheet-runtime.mjs` | 0 | 通过；[日志](i3/logs/sweep-test-parts-text-sheet-runtime.log) |
| `test-parts-text-sheet.mjs` | 0 | 通过；[日志](i3/logs/sweep-test-parts-text-sheet.log) |
| `test-parts-text-vector-runtime.mjs` | 0 | 通过；[日志](i3/logs/sweep-test-parts-text-vector-runtime.log) |
| `test-parts-text-vector.mjs` | 0 | 通过；[日志](i3/logs/sweep-test-parts-text-vector.log) |
| `test-parts-undo-steps-runtime.mjs` | 0 | 通过；[日志](i3/logs/sweep-test-parts-undo-steps-runtime.log) |
| `test-parts-vector-panel-runtime.mjs` | 0 | 通过；[日志](i3/logs/sweep-test-parts-vector-panel-runtime.log) |
| `test-parts-vector-runner-runtime.mjs` | 0 | 通过；[日志](i3/logs/sweep-test-parts-vector-runner-runtime.log) |
| `test-parts-w5-regression.mjs` | — | 旧总控读取外部工作区与 AppData；逐叶子执行；按项目 suiteOnly 策略未启动总控 |
| `test-quick-elements-runtime.mjs` | 0 | 通过；[日志](i3/logs/sweep-test-quick-elements-runtime.log) |
| `test-quick-elements.mjs` | 0 | 通过；[日志](i3/logs/exact-stubs-test-quick-elements.log) |

### I / I2 修复项及相关补验

拆件类已包含在上表；P11 的两项在夹具地址修正后再跑。其余点名的 I / I2 修复项、投影 UI 所需的离线协议生产者，以及 I2 的 V/M/bench 相关项，逐项结果如下。结构优化 UI 缺历史真实候选，实际尝试后失败，未改其测试或生成替代样本；其余成功项没有借用旧缓存的通过状态。

| 补验测试 | 退出码 | 结果 |
| --- | ---: | --- |
| `test-parts-assembly-cache-runtime` | 0 | 通过；[日志](i3/logs/extra-test-parts-assembly-cache-runtime.log) |
| `test-parts-export-nocanvas` | 0 | 通过；[日志](i3/logs/extra-test-parts-export-nocanvas.log) |
| `test-parts-pdf-font-fallback --native` | 0 | 通过；[日志](i3/logs/extra-test-parts-pdf-font-fallback-native.log) |
| `test-vector-hotspots` | 0 | 通过；[日志](i3/logs/extra-test-vector-hotspots.log) |
| `test-p13-integration-runtime` | 0 | 通过；[日志](i3/logs/extra-test-p13-integration-runtime.log) |
| `test-vector-rebuild-ui-actions` | 0 | 通过；[日志](i3/logs/extra-test-vector-rebuild-ui-actions.log) |
| `test-vector-stage-ui` | 0 | 通过；[日志](i3/logs/extra-test-vector-stage-ui.log) |
| `test-vector-reference-projective-integration` | 0 | 通过；[日志](i3/logs/extra-test-vector-reference-projective-integration.log) |
| `test-vector-reference-projective-integration-ui` | 0 | 通过；[日志](i3/logs/extra-test-vector-reference-projective-integration-ui.log) |
| `test-vector-stacked-source-ui` | 0 | 通过；[日志](i3/logs/extra-test-vector-stacked-source-ui.log) |
| `test-vector-structure-optimize-ui` | 1 | 缺 autumn-compact.json 真实候选；需 Claude 主仓以 optimize-real 的产物补跑；[日志](i3/logs/extra-test-vector-structure-optimize-ui.log) |
| `test-vector-stacked-source` | 0 | 通过；[日志](i3/logs/extra-test-vector-stacked-source.log) |
| `test-vector-structured-unit` | 0 | 通过；[日志](i3/logs/extra-test-vector-structured-unit.log) |
| `test-vector-structured-gradient` | 0 | 通过；[日志](i3/logs/extra-test-vector-structured-gradient.log) |
| `test-vector-structure-optimize-off-baseline` | 0 | 通过；[日志](i3/logs/extra-test-vector-structure-optimize-off-baseline.log) |
| `test-chat-vision` | 0 | 通过；[日志](i3/logs/extra-test-chat-vision.log) |
| `test-chat-vision-ui` | 0 | 通过；[日志](i3/logs/extra-test-chat-vision-ui.log) |
| `p13-redraw-bench --dry-run` | 0 | 通过；[日志](i3/logs/extra-p13-redraw-bench-dry-run.log) |

### 构建、未做与交接

`npm run build -- --configLoader runner --outDir work/build-cache/p16-i3/dist` 退出 **0**，包含 tsc；[构建日志](i3/logs/build.log)。修改脚本及证据脚本语法、原断言 AST 对照、PDF 字典顺序正反回归均通过。相对指定 8f2b746 树的 `git diff --check` 退出 **0**。无参 `git diff --check` 退出 **2**，来自 HEAD=7d4734e 与既有 modelCards/modelKeys/partsTextLayout 三文件的 EOF 空行；它们与接手状态和指定树一致，本轮没有改动或顺手清理。[检查记录](i3/checks.json)、[范围核对](i3/scope.json)。

需 Claude 主仓补跑：clean 的 P9b 历史源、mask 的 T6 图片、core-perf 的冻结 before 基线、禁改 cross-origin 的主仓修订版，以及带 autumn-compact.json 的结构优化 UI。相关非零码全部保留。原生 OCR/LaMa 实推理、真实 GPU/ComfyUI、付费模型、原生桌面及图层 GUI、整套回归均未运行；OCR/去字/模型并发数属于确定性桩验收。没有启动或重启 MOMO，也未读 AppData 用户数据。

关键 JSON、原生 PDF 和日志已归档到 i3/final 与 i3/logs；整个 I 证据目录约 9.9 MiB，低于 20 MiB。清理前确认本轮 work/build-cache/p16-i3 实际在本工作区、链接点为0、无 scripts/src/tools 引用、node_modules 为26项，共707092345字节（约674.3 MiB）。自动审批在删除执行前以 `blocked by policy` 拒绝；没有换工具或命令绕过，目录仍在，释放0字节，node_modules仍26项。[清理预检](i3/cleanup-preflight.json)、[拒绝与保留记录](i3/cleanup.json)。
