# P13-W15 集成修复

基线树：`bcac3226b69093843206e584cb5fcac36de0f95a`。写入仅此工作区，独立端口 1473；不调用外部 Agent、不收费生成、不启动 MOMO、不读 AppData、不提交。

## 执行计划与检查点

- [x] 读取项目指令；将本轮前的 scripts/src/tools/poster 副本及 SHA256 保存到 `work/build-cache/p13-integ/before/` 和 `before.json`。
- [x] 统一 G 盘环境、证据输出及 Vite 端口/监听范围；顺序复跑本轮相关叶子测试，记录初始失败。
- [x] 逐项确认根因：产品冲突、测试桩、基线/环境或有依据的行为变化；最小修复并补回归。
- [x] 五组真实组件集成回归；字体路径到清单/复制的全链路桩验证及沙箱外命令。
- [x] 完整回归、tsc/build、Rust poster_local/export；保存最终分类表和汇总。

顺序驱动 `node scripts/run-p13-integ.mjs`。单项重跑可追加 `parts-text-only` 等名字。`MOMO_QA_RUN_LABEL=final` 保存最终结果，日志/截图/二进制只进缓存。旧套件总控因默认构建、Python/外部工作树或重复覆盖证据而不运行，其叶子用例由本驱动直接执行，原因列于汇总 `excluded`，不将排除记作通过。

## 修复与结果

首轮 141 个脚本：92 退出 0、49 非零；结构校对旧默认路径那次退出 0 不作为本地验收。全量顺序重跑及定向返工后的最新结果：**131/143 退出 0，12 个保留非零**，见 [summary.json](summary.json) 和 [validation-summary.json](validation-summary.json)。原始全量日志记录保留在 [final.json](final.json)，后续复跑覆盖结果只更新 summary，不改写旧失败记录。

产品仅两处：空字体任务等待本稿全部合并 OCR 完成，防止抢占同一任务 ID；Python 字体枚举增加 filePath。其余为测试/桩/宿主和证据调整，详见 [changed-files.json](changed-files.json)。未修改三份保护算法、指纹输入或 Rust 源码，Cargo 本地配置已原样恢复，见 [protected-files.json](protected-files.json)。

合并 OCR 修前停在 10 秒补行等待，修后原选择/撤销脚本 40 项通过；交互 P95 5.5ms，多框缩放 P95 3.8ms，原门限 16ms。单件和混合件的抢占回归修前均失败、修后退出 0；日志在缓存 merge-font-order-before.log、merge-font-mixed-before.log。截图：[selection-black.png](selection-black.png)。

### 字体路径附带

`worker.py fonts()` 原来不输出文件路径。仅给每条字体记录补 `filePath = str(path.resolve())`；`PosterFont` 已有该可选字段，`posterLocal.posterFonts()` 原样透传，清单和 PSD/TIF/ZIP 的复制分支已消费该字段，无需重复改服务或重写复制逻辑。Rust poster_local.rs 通过 include_str! 嵌入 worker.py，实际桌面宿主需重新编译后才会使用新字段；本轮未启动或重启 MOMO。

`test-parts-font-files` 增加生产 Python 输出契约检查，使用 **真实 posterLocal.ts** 接收字体枚举 IPC 桩，继续走真实清单/复制/ZIP：开源字体字节进入 `fonts/`，非开源字体只列名字，缺路径及复制错误明确写清单。旧真实字体表仍为 0/1654 路径，属于只读夹具，不伪改为新结果。

沙箱外真实检查（先将 `MOMO_QA_PYTHON` 指向含 fontTools 的既有 Python；不安装依赖）：

```powershell
$env:TEMP = (Resolve-Path work/build-cache/p13-integ).Path; $env:TMP=$env:TEMP; $env:TMPDIR=$env:TEMP
& $env:MOMO_QA_PYTHON -B scripts/check-p13-font-paths.py --out work/build-cache/p13-integ/real-font-paths.json
```

成功要求字体非空、每项都含实际存在的绝对文件路径，并按产品同一开源名称规则选一项复制到缓存 font-path-check/fonts/，核对 SHA256。无已识别开源字体时明确失败；不加载 OCR/LaMa 或发送模型请求。此命令尚未在沙箱外执行。

## 五条真实组件集成回归

`test-p13-integration-runtime` 已 5/5 通过，详情 [integration-results.json](integration-results.json)。模型/原生 IPC/磁盘是可观测桩，组件、草稿、调度和导出逻辑使用产品模块；无付费请求。

| 合并组合 | 实际检查 |
|---|---|
| W2+W5 | 真实像素判定纯文字，重绘请求 0；内存 rendered 缓存非枚举且不落 JSON，冷载重建并在文字组件显示 |
| W11+W2 | 实际 ExportStep 导出 PDF，只含原生文字 2027 和 1 组，0 图片；另由原生 PDF 叶子验证 Rust/Poppler 图层与像素 |
| W10+W1+W4 | 删除后撤销，菜单选 gpt-4.1，真实关闭并从原节点溯源重开，总稿节点仍保留模型及 A/B/C；识别请求 0 |
| W3+W7 | 6 个桩重绘峰值并发 3，分段耗时完整，百分比单调至 100，运行中真实 RunChips 显示 33%，结束移除 |
| W6+W5 | 实际结构优化并切改前，7 份重复候选通过产品保存瘦身为 1，关闭重开后改后 SVG 可恢复 |

## 当前验证记录

- `tsc --noEmit`：退出 0。`npm run build -- --configLoader runner --outDir work/build-cache/p13-integ/dist`（含 tsc）：退出 0。
- `cargo test --offline --manifest-path src-tauri/Cargo.toml --features ort/alternative-backend poster_local`：退出 0，6 项通过。
- 同参数 `cargo test ... export`：退出 0，38 项通过、3 项原生样例测试默认 ignored（`export_parts_pdf_samples`、`export_parts_pdf_fallback_samples`、`layer_export_photoshop_sample_assembled`）。未将 ignored 记成通过。
- 本任务临时覆盖 `.cargo/config.toml` 使 target/TEMP/TMP/TMPDIR/ORT_CACHE_DIR 全在本工作区 G 盘；结束前恢复原文件，不纳入补丁。`TAURI_CONFIG={"bundle":{"resources":[]}}` 仅用于本次测试进程。
- `test-run-task-coverage`：第 12 轮 `2f6083e` 的完整源码与其原清单重跑仍退出 1。旧清单日期 11-03，已遗漏 11-04～11-06 的拆件/Worker 入口；继续保留精确对账门禁，未自动重写涉及全仓的审计结论。对照日志：`work/build-cache/p13-integ/task-coverage-baseline.log`。
- 本轮 78 个新增/改动 Node 脚本语法检查均通过；三份受保护算法文件的 SHA256 与本轮前一致，见 `protected-files.json`。生命周期测试补入的两行已恢复原 CRLF；归一化文本完全相同且语法复检退出 0，见 `script-syntax.json`。

### 断言与宿主调整的理由

1. 纯文字用例的基线改为 `MOMO_QA_BASELINE_REF`（默认任务指定树）；只比较付费结果的指纹函数。W1 合法改变请求提示词，因此不再把整个请求函数当作不可变化的字节合同。描述与请求的实际行为仍由原有描述/重绘测试检查；其余纯文字检查未删减。
2. 旧背景测试手造报价缺少 W2 增加的 `ids`。改用真实 `quoteQuickElements()`，继续检查真实请求、结果、Alpha、抠底、锁框及失败保护。
3. 调度 VM 的两个动态 Agent 事务模块原来未提供桩。明确给出空账本和事务检查边界，并新增“存在未完成采用事务时不启动生成器”的拒绝断言；旧结果不能冒充完成的断言保持。
4. 旧 DPI 用例等待的常驻转曲按钮已移入导出菜单，只读夹具不允许打开实际导出。改为等待统一导出入口并断言仍被只读禁用，展开真实质量小结后保留“可编辑文字 1 项”提示断言；36 个主题/DPR/视口/文字组合及几何阈值保持。
5. P12 原生 PDF 测试壳仍按旧的 `Vec<u8>` 返回值抽取函数。W11 改为带警告且含 PDF 图层辅助函数；改为复用同源完整 `export.rs` 壳的公开入口，继续运行真实 Rust/Poppler 和字节对照。
6. `test-vector-parts-vision` 把 W6 默认开启的结构优化结果与没有优化的旧版逐字节比较。复现中默认路径 `M10.4477,9.9555…`、旧路径 `M10.4437,9.9738…`；显式 `structureOptimize:'off'` 后，原有 SVG、parts、plan、metrics 的全部严格对照通过。新增缺省仍须启用优化的断言，未改算法或数值容差。修后命令 `MOMO_QA_RUN_LABEL=vision-compat-repair node scripts/run-p13-integ.mjs vector-parts-vision` 退出 0。
7. 旧矢量参考/结构分析宿主把 `boards[id]` 桩成 `{}` 或仅 `{id}`；W5 按画布查找节点后触发 `nodes.some` 错误。补成真实画布合同中的 `nodes:[],edges:[]`，真实来源/CAS/取消/预算断言继续执行。
8. `test-vector-reference` 首先归一化草稿后又原位添 `referenceRebuild`，与 W5 的不可变对象缓存合同冲突。改为与真实 store/UI 一致的新外层对象，仍精确检查偏好往返及所有坏值拒绝；不清缓存或绕过校验。
9. 旧舞台 UI 用例引用已随旧引擎下线的保护框与锁色控件。保留工具/快捷键/aria/Space/失焦/卸载检查，明确断言旧保护入口不存在，输入焦点改用现有“结构主体观察”；移动禁用原因仍精确检查“共边编辑不可用”。未恢复已下线功能。
10. 参考预算/媒体测试未创建输出父目录；按 `MOMO_QA_EVIDENCE` 建目录。投影 UI 依赖生产者生成的真实 `.momoflow`/SVG，驱动显式先跑生产者并共用本轮缓存，避免读旧 `integration-final-2`；未伪造文件或跳过校准/回读断言。

11. 结构分析的 Node 宿主旧桩仅提供 imageDims，而产品探测已改为 DOM Image/Alpha 路径。测试用 Sharp 仅替代图片解码，保留真实字节读取、SHA256、取消及尺寸/字节预算检查；旧候选先经过真实 normalizeVectorCandidate，再严格比较完整候选对象，避免把新增 operation 默认值误判成候选内容变化。
12. W5 颜色列表仅在展开时计算。渐变 UI 回归先真实点击颜色摘要，再保留原有调色板、渐变和手动合并的精确断言；不恢复关闭面板时的无用计算。
13. W8 把不足 2048 点的小轮廓合批，原单部件 15 小方块不再触发线程，M1 又逐部件拟合，拆成小掩码也不能覆盖该合同。合成故障源每轮廓改为 160+i 点；真实管线保持原 15 方块及相对构图、等比放大 6 倍，使单部件轮廓总点数跨 2048，正式 run/M1 均实际 mode=parallel。全部串并行字段/字节、回退、禁用、超时、完整进度及透明内区承托断言保持，另加小输入零线程断言；MOMO_QA_DIST 指向本轮正式产物。600 轮廓的额外压力探测未计为通过，原始错误继续单独记录。

14. 文字分组的无文字 PDF 对照首轮通过、全量重跑失败：同一 SVG 的两份 3901 字节 PDF 中，W11 图层包装 3/7 号对象物理次序交换，xref 偏移随之变化；逐对象内容完全相同。仅规范既有 XObject 字典不足，因此先严格验证所有 xref 指向的 ID/代数/偏移，再按 ID 比较全部对象字节、header、trailer。没有忽略对象内容、层属性、流数据或引用；新增改内容一个字节及错误 xref 必须被检出的断言，TIF 仍原始逐字节相等。

15. 生命周期夹具原先把同一 SVG 仅换 id/preview 当成第二候选。W5 正常瘦身后映回已应用候选，采用在读取原图前已被拒绝，使等待 hash 的用例超时、相邻拒绝用例却空通过。第二候选改成实际不同的红色矩形与对应 PNG/SHA，保留全部取消/CAS/换图断言，并新增必须报“保留的原图内容已变化”的精确检查；未改变产品去重或采用守卫。

16. 投影接线旧用例要求“先明确准备高清参考”，但当前 getVectorRebuildExecutionPlan 已把 inkvec-quality 等下线引擎转入结构重绘。该项改为真实执行计划必须是 structured-redraw、容差 1，原图参考 origin 保留，旧本地执行入口仍明确报下线、0 IPC/0 落盘；结构重绘实际运行另由现有 Worker/组件回归覆盖。投影 UI 只补新增 ModelPicker/资产工具导出（utils 使用生产实现）、画布桩与 Markdown loader，原 UI 断言保持；导出按当前菜单→SVG 触发，仍核对实际输出文件字节。

17. 额外审计发现 test-vector-structure-review 默认 main 仍是外部主仓，初次运行的未覆盖依赖不属于本工作区，故其初次退出 0 不作为本地验收。已改成本工作区默认，并由驱动强制固定两类项目目录后重跑；没有沿用该次结果。其余相关叶子与 helper 的外部项目/AppData 字面路径已检查，跨工作区总控不执行。

## 补充压力探测交接

额外 600 个小轮廓（256×192，单文字掩码）的不透明 run/M1 均 parallel、6 线程，串并行字节相等；透明变体返回 TypeError，不能算通过。展开正式 Worker 的既有错误脱敏分支后，原始错误是 `Cannot read properties of undefined (reading 'gradient')`。栈定位 `mergeNearbyObjects`：`optimize.ts:200` 的 `drawingPaints(...).find(p=>p.compound)` 没有对象，随后 `svg([compound])` 在第 188 行访问 gradient。**这是实际结构优化边界异常，尚未修复**，不是测试超时或这三份受保护渐变算法的已定位错误。

未证明其由合并引入，按本任务产品修改范围保留算法，交接 Claude/W6 核验；不得把它写成绿色。复现脚本 [p13-optimize-stress.mjs](../../../../scripts/p13-optimize-stress.mjs) 只展开错误栈，不改变产品数学、质量门或 90 秒时限：

```powershell
node scripts/p13-optimize-stress.mjs --transparent-only
```

先按本页命令构建到本轮缓存；脚本自行固定 G 盘 TEMP/TMP/TMPDIR，使用 QA 端口 1473。无模型请求。完整记录见 [additional-stress.json](additional-stress.json)，大日志留缓存。建议核验复合路径无法成立时应拒绝该组并保留原路径，继续原质量门；本轮没有应用该产品更改。

## 全部失败逐项分类

覆盖首轮 49 个失败、重跑新发现的文字分组 PDF 次序问题及旧默认跨工作区记录；表中状态采用最新实际退出码。未把缺夹具、基线失败或未执行的真机检查记成通过。

| 脚本 | 分类及根因 | 处理 | 最新状态 |
|---|---|---|---|
| `test-parts-selection-runtime.mjs` | **产品冲突**：W2 空字体 Hook 抢占同稿合并 OCR 的 quick-elements 任务 ID，排队 OCR 见忙碌后退出，pending 不再推进。 | 本稿有任意 mergeOcrPending 时暂停空字体任务；增加单件与混合件次序回归，保留原真实选框/撤销/补行断言。 | 退出 0 |
| `test-parts-assemble.mjs` | **测试桩缺导出**：W2/W5 合并后引入 quickElementTextOnly、quickElementPixelBox、cachePartTextRendered 或字体名称导出，旧隔离桩不完整。 | 仅补真实导出合同对应的边界桩，保留原断言。 | 退出 0 |
| `test-parts-pdf-font-fallback.mjs` | **测试桩缺导出**：W2/W5 合并后引入 quickElementTextOnly、quickElementPixelBox、cachePartTextRendered 或字体名称导出，旧隔离桩不完整。 | 仅补真实导出合同对应的边界桩，保留原断言。 | 退出 0 |
| `test-parts-text-vector.mjs` | **测试桩缺导出**：W2/W5 合并后引入 quickElementTextOnly、quickElementPixelBox、cachePartTextRendered 或字体名称导出，旧隔离桩不完整。 | 仅补真实导出合同对应的边界桩，保留原断言。 | 退出 0 |
| `test-quick-elements.mjs` | **测试桩缺导出**：W2/W5 合并后引入 quickElementTextOnly、quickElementPixelBox、cachePartTextRendered 或字体名称导出，旧隔离桩不完整。 | 仅补真实导出合同对应的边界桩，保留原断言。 | 退出 0 |
| `test-parts-comfy-engine.mjs` | **测试桩缺导出**：W3/W7 新增 updateTask，旧任务桩缺导出。 | 补进度边界桩，不改请求或结果断言。 | 退出 0 |
| `test-parts-cross-origin.mjs` | **测试桩缺导出**：W3/W7 新增 updateTask，旧任务桩缺导出。 | 补进度边界桩，不改请求或结果断言。 | 退出 0 |
| `test-parts-mask.mjs` | **测试桩及缺夹具**：旧桩缺 updateTask；本机 Canvas 拒绝带 caBX 元数据的有效 PNG（移除该元数据后可解码），继续后还缺 T6 历史夹具。 | 补桩，真实夹具用现有 Sharp 解码为原 RGBA，不改只读源图；保留像素/面积断言及缺夹具退出 1。 | 退出 1；详见根因 |
| `test-parts-redraw-background.mjs` | **测试桩及过时构造**：旧桩缺 updateTask，手造报价缺少 W2 增加的 ids。 | 补桩，改用真实 quoteQuickElements 构造报价，原请求/Alpha/抠底/失败保护断言保持。 | 退出 0 |
| `test-parts-box-lock-runtime.mjs` | **固定端口**：服务端使用任务端口后，导航 origin 仍写死 1432。 | 端口与 origin 共用 MOMO_QA_PORT；无断言变更。 | 退出 0 |
| `test-parts-comfy-runtime.mjs` | **固定端口**：服务端使用任务端口后，导航 origin 仍写死 1432。 | 端口与 origin 共用 MOMO_QA_PORT；无断言变更。 | 退出 0 |
| `test-parts-core-perf-runtime.mjs` | **缺基线记录**：独立证据目录缺少 core-perf-before.json，无法比较内存。 | 驱动先在指定基线树实际跑 before，再执行 after；性能门限不变。 | 退出 0 |
| `test-parts-description-stale.mjs` | **Vite 宿主**：依赖发现产生 React 双实例，组件进入即 useRef 为 null。 | 共用预构建入口/依赖清单，noDiscovery，独占端口、G 盘缓存及监听忽略。 | 退出 0 |
| `test-parts-detect.mjs` | **固定临时路径**：夹具 helper 覆盖完整环境，将 TEMP 指到不存在的旧目录，Playwright mkdtemp 失败。 | 沿用调用方 TEMP/TMP/TMPDIR，创建目录。 | 退出 0 |
| `test-parts-layer-groups-runtime.mjs` | **固定入口路径**：缓存目录可配置后，浏览器仍导航旧 work 目录，读到错误/旧入口。 | 按实际缓存目录计算 URL；保留图层对象及严格性能断言。 | 退出 0 |
| `test-parts-panel-perf-runtime.mjs` | **固定入口路径**：缓存目录可配置后，浏览器仍导航旧 work 目录，读到错误/旧入口。 | 按实际缓存目录计算 URL；保留图层对象及严格性能断言。 | 退出 0 |
| `test-parts-p9a-runtime.mjs` | **过时定位**：状态 DOM 已从 qe-footer 直接 span 移到 qe-status role=status。 | 仅改精确定位器，原已选/就绪文字及行为断言不变。 | 退出 0 |
| `test-parts-pdf-layers.mjs` | **测试宿主路径/接口**：复制 harness 到缓存破坏相对导入；P12 原生 PDF 壳按旧 Vec<u8> 接口抽函数，W11 已增加警告和 PDF 图层助手。 | 原地导入并参数化 baselineRef，复用同源完整 export.rs 测试壳；真实 Rust/Poppler/字节对照保留。 | 退出 0 |
| `test-parts-vector-panel-runtime.mjs` | **固定临时目录**：TEMP 校验与导航写死 p11-w4；本地请求白名单也仍只准 1431，导致正确 1473 页面被自己的离线拦截器拒绝。 | TEMP/导航/离线白名单统一使用本轮缓存和 MOMO_QA_PORT；保留精确 G 路径与禁止外网校验。 | 退出 0 |
| `test-parts-vector-runner-runtime.mjs` | **固定临时目录**：TEMP 校验与导航写死 p11-w4；本地请求白名单也仍只准 1431，导致正确 1473 页面被自己的离线拦截器拒绝。 | TEMP/导航/离线白名单统一使用本轮缓存和 MOMO_QA_PORT；保留精确 G 路径与禁止外网校验。 | 退出 0 |
| `test-run-flow-outcome.mjs` | **测试动态模块桩**：VM 没提供新增 Agent 采用事务的动态导入。 | 补空事务账本/检查边界，新增未完成采用事务拒绝断言，保留 fresh outcome 检查。 | 退出 0 |
| `test-run-task-coverage.mjs` | **既有审计失败**：11-03 清单与 P12 起新增的 async/Worker 入口不匹配；完整 2f6083e 源码+原清单也退出 1。 | 保留精确对账门禁，不重写全仓审计清单；保存真实基线运行日志。 | 退出 1；详见根因 |
| `test-vector-glyph-editor.mjs` | **测试加载器**：依赖链新增 Skill 的 .md?raw，esbuild 壳没有 Markdown 文本 loader。 | 添加 .md 文本 loader；字形编辑断言不变。 | 退出 0 |
| `test-vector-rebuild-core.mjs` | **测试桩缺导出**：执行边界桩缺 useUi、toDataUrl、shrinkForVision、parseJsonLoose。 | 补隔离边界，真实核心和执行计划断言继续运行。 | 退出 0 |
| `test-vector-rebuild-lifecycle.mjs` | **测试桩缺导出**：旧桩缺 useUi/DEV；补齐后第二候选与第一份 SVG 完全相同，被 W5 去重并映回已应用候选，等待原图 hash 永远不到；另一相邻用例曾因错误的提前拒绝而空通过。 | 补桩并定义非开发环境；使用实际不同的红色矢量及对应 PNG/hash 作第二候选，并新增必须报原图内容变化的精确断言，换主图/CAS/取消与20秒上限保留。 | 退出 0 |
| `test-vector-rebuild-ui.mjs` | **未启动所需测试服务**：此叶子只消费现有 Vite，首轮没有为它提供服务器，导航拒绝。 | 驱动按需建立并关闭独占 1473 的测试 Vite，不启动 MOMO。 | 退出 0 |
| `test-vector-rebuild-dpi.mjs` | **过时 UI 定位**：常驻转曲按钮已移入导出菜单，layoutOnly 夹具不能发起导出。 | 检查当前导出入口禁用及真实质量小结的可编辑文字数量；36 组主题/DPR/窗口/文字组合与几何门限保持。 | 退出 0 |
| `test-vector-parts-vision.mjs` | **合法缺省行为变化**：W6 默认 structureOptimize=auto，旧测试拿优化输出与未优化旧版逐字节比较。 | 仅旧版兼容对照显式 structureOptimize=off，SVG/parts/plan/metrics 全部严格相等；另断言缺省仍启用优化。 | 退出 0 |
| `test-vector-reference-projective-integration.mjs` | **画布桩不完整**：旧画布桩缺 nodes；补齐后仅剩“先准备高清参考”旧断言，当前下线引擎已转到 structured-redraw，旧本地执行入口明确拒绝。 | 补画布桩；旧拟合检查改为真实执行计划必须映到 structured-redraw/tolerance=1、旧本地入口必须报下线、source-original 保留、IPC 和落盘仍为 0。 | 退出 0 |
| `test-vector-reference-redraw-lifecycle.mjs` | **画布桩不完整**：boards[id] 未提供 nodes，W5 来源查找调用 nodes.some 提前失败。 | 补真实画布 nodes/edges 合同，保留校准/持久化/取消/CAS/回收断言。 | 退出 0 |
| `test-vector-reference-projective-integration-ui.mjs` | **依赖生产者路径**：原先读取旧生产者目录；本轮依赖更新后还缺 describeModelSelection、hashDataUrl、sanitizeFilename、dataUrlToBytes，画布和 Markdown 加载合同也不完整。 | 驱动显式先跑生产者并共用本轮文件；补设置边界，三项 utils 直接抽取生产实现，补画布数组与文本 loader，全部 UI/校准/真实导出断言保留。 导出定位改为真实导出菜单→SVG，仍逐字节核对实际导出文件。 资产服务新增导出也补齐；未更改校准/取消/冻结/字节断言。 | 退出 0 |
| `test-vector-reference-redraw-budget.mjs` | **缺输出父目录**：证据重定向后未创建输出父目录。 | 按 MOMO_QA_EVIDENCE 创建目录，预算/媒体检查不变。 | 退出 0 |
| `test-vector-reference-redraw-media.mjs` | **缺输出父目录**：证据重定向后未创建输出父目录。 | 按 MOMO_QA_EVIDENCE 创建目录，预算/媒体检查不变。 | 退出 0 |
| `test-vector-reference.mjs` | **不可变缓存合同**：W5 归一化按对象身份缓存；旧用例归一化后原位修改 referenceRebuild。 | 与真实 store 一样使用新外层草稿对象，仍严格检查偏好往返和坏值拒绝。 | 退出 0 |
| `test-vector-stage-ui.mjs` | **过时 UI 控件**：旧保护框/锁色控件已随旧引擎下线，禁用原因和主体观察入口已更新。 | 明确断言旧入口不存在，用当前主体观察输入测试焦点，工具/快捷键/Space/aria/卸载检查保留。 | 退出 0 |
| `test-vector-structure-analysis.mjs` | **测试宿主及规范化**：旧 Node 解码桩与 DOM Image/Alpha 探测不匹配；原候选未归一化，比较遗漏新增 operation 默认值。 | Sharp 只替代解码并保留真实字节/SHA/预算/取消；夹具经真实 normalizeVectorCandidate 后严格比较完整候选。 | 退出 0 |
| `test-vector-structured-gradient-runtime.mjs` | **合法延迟计算变化**：W5 关闭颜色列表时不再计算调色板，旧用例在关闭状态等待内容而超时。 | 先真实展开颜色摘要，再执行原精确调色板/渐变/合并断言。 | 退出 0 |
| `test-vector-structured-parallel-chrome.mjs` | **固定产物路径及合批变化**：W8 将不足2048点的小轮廓合批，原15小方块不再触发线程；正式Worker还写死根 dist。逐部件 M1 也要求单部件本身跨批，不能仅拆成多个小掩码。 | 合成故障源160+i点；真实管线将原15方块等比放大6倍，单部件轮廓点数跨2048，run/M1实际断言parallel。Worker从本轮构建加载，所有字节/进度/透明承托/回退/超时门限保持，并加小输入零线程断言。 | 退出 0 |
| `test-vector-structured-parallel-fit.mjs` | **合法合批变化**：W8 将不足2048点的小轮廓合批，原15小方块不再触发线程；正式Worker还写死根 dist。逐部件 M1 也要求单部件本身跨批，不能仅拆成多个小掩码。 | 合成故障源160+i点；真实管线将原15方块等比放大6倍，单部件轮廓点数跨2048，run/M1实际断言parallel。Worker从本轮构建加载，所有字节/进度/透明承托/回退/超时门限保持，并加小输入零线程断言。 | 退出 0 |
| `test-parts-clean.mjs` | **缺历史夹具**：缺冻结历史 partsClean.ts 源码和 candidate 证据，不在 bcac3226/2f6083e 中。 | 保留原断言及退出 1，记录缺失绝对路径；不伪造历史算法。 | 退出 1；详见根因 |
| `test-vector-alpha-native.mjs` | **缺历史夹具**：缺 work/build-cache/vector-samples/duck-2880.png。 | 保留退出 1，不以新图冒充原实图。 | 退出 1；详见根因 |
| `test-vector-structured-automatic.mjs` | **缺历史夹具**：缺 转矢量测试/画板 1.png 及后续 P2c 只读证据；基线树也未收录。 | 保留原断言和退出 1；脚本中的 SKIP 文案不计为通过。 | 退出 1；详见根因 |
| `test-vector-structured-joints.mjs` | **缺历史夹具**：缺 转矢量测试/画板 1.png 及后续 P2c 只读证据；基线树也未收录。 | 保留原断言和退出 1；脚本中的 SKIP 文案不计为通过。 | 退出 1；详见根因 |
| `test-vector-structured-manual.mjs` | **缺历史夹具**：缺 转矢量测试/画板 1.png 及后续 P2c 只读证据；基线树也未收录。 | 保留原断言和退出 1；脚本中的 SKIP 文案不计为通过。 | 退出 1；详见根因 |
| `test-vector-structured-parity.mjs` | **缺历史夹具**：缺 转矢量测试/画板 1.png 及后续 P2c 只读证据；基线树也未收录。 | 保留原断言和退出 1；脚本中的 SKIP 文案不计为通过。 | 退出 1；详见根因 |
| `test-vector-structured-refit.mjs` | **缺历史夹具**：缺 转矢量测试/画板 1.png 及后续 P2c 只读证据；基线树也未收录。 | 保留原断言和退出 1；脚本中的 SKIP 文案不计为通过。 | 退出 1；详见根因 |
| `test-vector-structured-simplify.mjs` | **缺历史夹具**：缺 work/build-cache/vector-samples/duck-192.png。 | 保留原断言和退出 1，已运行的合成断言不代表完整实图检查通过。 | 退出 1；详见根因 |
| `test-vector-svg-structure.mjs` | **缺历史夹具**：缺 work/build-cache/vector-samples/duck-192.png。 | 保留原断言和退出 1，已运行的合成断言不代表完整实图检查通过。 | 退出 1；详见根因 |
| `test-vector-svg-audit.mjs` | **缺历史夹具**：历史 SVG 目录缺预期 11 个 duck/board/semantic 文件，实际 0；两个基线树也未收录。 | 保留精确 11 文件要求和退出 1，其余 4 组实际 DOM 审计继续执行。 | 退出 1；详见根因 |
| `test-parts-text-groups.mjs` | **PDF 非确定序列化**：同一 SVG 的两份 PDF 都为 3901 字节，W11 的 3/7 号包装对象物理输出次序随机交换，xref 偏移相应变化；旧用例仅规范 XObject 字典，首轮偶然同序通过。 | 先严格核验经典 xref 的全部 ID/代数/偏移，再按 ID 比较全部对象字节及完整 header/trailer；保留 XObject 字典规范化，新增内容改字节及坏 xref 必须检出的断言。 | 退出 0 |
| `test-vector-structure-review.mjs` | **错误默认工作区（初次结果不采信）**：旧脚本默认 main 为外部主仓，只有部分模块被当前文件覆盖，初次退出 0 不能证明本工作区完整行为。 | 默认 main 改为本脚本工作区，驱动显式固定 VECTOR_STRUCTURE_PROJECT/VECTOR_REFERENCE_PROJECT；只采信修后本地重跑。 | 退出 0 |

缺夹具路径与两个基线树的收录检查见 [missing-fixtures.json](missing-fixtures.json)；脚本基线核对见 [baseline-source-check.json](baseline-source-check.json)。保留失败均须补原始夹具或完成既有全仓审计，未伪造图像/历史算法、放宽容差或改写审计清单。
