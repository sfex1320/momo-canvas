# stk5-speed：回归缓存与执行指纹

基线 e16618fee0f045144b4dcfa5ff3c2dd0f0a0baac。仅修改驱动、QA 和相关测试；未改 src、src-tauri、排除登记、分片数量或并发；未提交、推送、安装依赖或跑整套回归。

## 改前量化

基线取实测 `list-before.json`（normal）：835 个逻辑测试、854 个执行项；6 项没有历史时长，14 个普通档分片使用汇总时长分摊。以下均为历史执行工作量，不能当作墙钟或实测提速。

| 项目 | 数量 | 已知工作量 ms | 占总工作量 |
| --- | ---: | ---: | ---: |
| normal 全部 | 854 | 36,501,147 | 100% |
| 有效保守模式 | 127 | 10,005,496 | 27.411% |
| serial | 74 | 5,596,320 | 15.332% |
| alwaysRun | 23 | 1,638,126 | 4.488% |
| smoke（含驱动自测） | 7 | 560,104 | 1.534% |
| 其中业务 smoke | 6 | 233,496 | 0.640% |

前置 tsc/build 另加 2 项 serial/alwaysRun、74,374ms；计入后 serial76、alwaysRun25。驱动自测占 smoke 的58.312%（326,608ms）。full仅投影为835逻辑/894执行、保守114、未知6，没有新增full驱动实测。

127 项有效保守模式原因互斥分解：32 项完整但保守的报告（1,782,908ms）；32 项历史失败（4,607,722ms）；39 项依赖报告仍为旧schema2（147,835ms）；14 项普通档分片没有精确记录（分摊3,462,547ms）；6 项无历史（不计已知时长）；3 项未执行（12ms）；1 项cacheable:false（4,472ms）。

原始历史缓存另有40项实际conservative、1,825,093ms，占原始898条执行记录工作量4.192%。分类：源码解析10项/66,679ms，Node上报12项/201,739ms，Vite采集8项/1,232,346ms，esbuild虚拟资源4项/10,543ms，esbuild失败2项/325,866ms，外部解释器5项/87,803ms。Node/Vite有1项交集，不能相加当独立项数；原始缓存还混存full和normal旧分片，不能作当前总量。

## 指纹分层

执行核心按原始字节计算：`integ-execution.mjs` 的前置构建、端口分配、启动排队、生产者状态、环境、超时与结果判定，`integ-execution-policy.mjs` 的实际槽位/浏览器上限、依赖就绪与串行阶段，`integ-inputs.mjs`、采集器、编译指纹、分片助手；发现/分类模块保守保留核心。TS 加载器和渐变协议按测试条件加入。

外围不再直接全局纳入：`run-p13-integ.mjs` 的编排与 summary，`integ-report.mjs`、`integ-cache-io.mjs`、`results-cache.mjs`、解释证据助手，以及 `integ-schedule.mjs` 的排序和估算。资源上限已经与排序分离；实际并发没有改变。

policy/outside JSON 不再整文件注入每项指纹。只记录本测试生效的 timeout、分片、依赖、组别、lane、redirect、smoke、alwaysRun、预期失败、生产者、共享服务、产物要求等值；结果分类函数另计核心签名。真实读取某个 QA 文件或策略表的测试仍依赖它。旧记录只有“无实际访问来源、也不在静态闭包”的注入项才能剔除。保守模式仍覆盖全部代码，因此外围修改仍可能使这些保守项重跑，没有为了命中漏依赖。

真实隔离项目证明：外围存储、报告、排序、编排模块和别项策略改动保持 2/2 命中；自己的 timeout 只失效 1 项；执行代码、实际资源规则、真实间接源码变化失效 2 项。PNG 产物修改、JSON 产物新增也失效。见 [driver-fingerprint-results.json](driver-fingerprint-results.json)。

## 依赖采集修复与反例

- TS 补后缀只在同加载器、同父模块、已知后缀且随后成功解析时恢复；失败候选仍记录为原始负输入，新建优先候选必须失效。十项原先回退的真实 TS 测试已成功重采为 runtime。
- 正常继承 root/session/out/fixture roots/dist 的子进程可完整合并动态孙进程；缺钩子、改会话或改变采集域继续保守。
- Vite 公共 createServer/build 自动接入模块图；仅导入未执行可以证明完整。preview 必须与驱动声明的完整生产产物 manifest 匹配，包括图片、字体、JSON。空图、未关闭、未知执行入口继续保守。
- esbuild 只认真实 onLoad 返回的内联代码，不再按 namespace 名字猜资源；真实原文及 watchFiles/watchDirs 均保留。四项原先回退的真实虚拟资源测试已成功重采为 runtime。
- 普通目录枚举保留原文策略。专用 readDirectoryNames 只观察名字和类型，新增/删除/改名失效；实际读取成员后仍按内容失效。递归枚举暂不冒充完整。
- Vite/chokidar/readdirp 监听扫描按实际 vendor 堆栈范围识别，枚举与元数据只计父目录名称；Windows realpath 的异步内部 lstat 用 AsyncLocalStorage 传递已核验来源。真实读文件、用户 realpath、未知或插件帧继续按原文/元数据计入。真实工作区 Vite watcher 和普通 realpath 均有反例。
- 独立保存 fixtureCollection 完整性。只有能证明完整，才将保守代码模式的 docs/qa 收窄为实际读取内容。反例证明：修改 docs/qa/actual/input.txt 失效，修改未读取的 docs/qa/unrelated/input.txt 命中。

23 个正反例及生产指纹检查见 [deps-coverage-summary.json](deps-coverage-summary.json)。原有空图、缺钩子、坏报告、原文/目录/类型检查等拒绝和失效断言保持成立。旧 v2 不仅缺访问元数据，还缺 integrations/skills/public、编码路径等修复，不能补几个字段就升级；旧 conservative 已丢失精确清单，也必须成功重采。

## 驱动自测与冒烟

实际旧 smoke 表为六项业务链路加一项驱动自测，并非七项业务链路。已移除驱动自测的 smoke/alwaysRun；六项业务冒烟完全保留，没有擅自补一个未经指定的第七项。工作中已提出该清单差异，并按默认方案记录。

list-structure / hashInputs:false 保留完整发现、资源审计、分组、生产者顺序、分片与输入路径合同，仅省掉内容指纹计算；只用于清单合同检查。正式 list、explain、estimate 和运行仍计算完整指纹。新增测试对照了两种清单的执行合同。

驱动自测真实重采为 runtime：src 内容依赖仅剩 15 个测试脚本，另有 46 个名称目录；不再依赖普通产品源码字节。历史 326,608ms，最终代码本轮 19,269ms（负载和夹具不同，仅作参考）。自己的测试、驱动或发现相关输入变化时仍会运行。

第4条仍有明确限制：p14-integ-runner、p16-integ-output、p18-integ-deps 并未达到只依赖驱动文件，当前保守记录仍会因任意 src 改动失效。p18 实际运行8项产品测试，源码本来就是输入；p14故意缺钩子/改变子root，p16故意让esbuild失败且没有metafile，无法证明完整闭包。不能以 fake cwd 或自测白名单删掉依赖；后续需要独立外层采集通道或将纯探针与产品采集拆成独立缓存记录，同时完整保留覆盖。嵌套故障探针、私有 unref Worker、外部解释器等无法证明完整的回退继续保留。

## 三种缓存模拟

| 当前 normal 同一清单 | 改前 | 改后 |
| --- | ---: | ---: |
| 保守执行项 | 127 | 115 |
| 保守已知工作量 | 166.76分钟 | 168.31分钟 |
| 占全部已知工作量 | 27.411% | 27.667% |
| serial 数量 / 已知工作量 | 74 / 93.27分钟 | 74 / 93.27分钟 |
| alwaysRun 数量 / 已知工作量 | 23 / 27.30分钟 | 22 / 21.86分钟 |

保守项净减少 12 项。十项 TS 和四项 esbuild 虚拟资源真实重采为 runtime；两项原来 runtime 的业务冒烟在本工作区缺夹具而失败，故必须回退，导致已知保守工作量占比没有下降。没有把失败伪装成完整依赖。前置 tsc/build 的 2 项、74,374ms 另计，仍每轮执行。

| 输入变化 | 改前：重跑逻辑 / 执行项；估算墙钟 | 改后：重跑逻辑 / 执行项；估算墙钟 |
| --- | ---: | ---: |
| 无额外改动的归一化基线 | 102 / 114；73.19分钟 | 97 / 109；66.74分钟 |
| 只改 stickerWorkflow.ts 一处真实行为 | 215 / 227；158.02分钟 | 199 / 211；156.70分钟 |
| 只改 results-cache.mjs 外围注释 | 835 / 854；185.30分钟 | 191 / 203；156.79分钟 |
| 只改 pixel-worker 自己的 timeout +1ms | 835 / 854；185.30分钟 | 194 / 213；171.38分钟 |

表内保留失败、旧报告、缺分片、计时和冒烟等固有冷项，因此“只改外围”不会变成零重跑。它消除了改前整体指纹造成的全冷；部分未重采的旧报告仍保留 Vite 监听目录过度采集，无法凭旧字段安全删除，首次冷跑后才会应用新监听采集边界。

旧缓存未归一化直接读：改前 854/854 未命中，改后 854/854 未命中，均成功读取、没有崩溃。指纹算法升级仍需首次整套冷跑；上述暖态投影没有免除这次冷跑。

| 仍保守的原因（互斥） | 执行项 | 已知工作量 |
| --- | ---: | ---: |
| 历史失败，须先成功重采 | 31 | 71.75分钟 |
| 旧 schema2，须成功重采 | 37 | 2.38分钟 |
| 无历史成功记录 | 6 | 0.00分钟 |
| 已采集，依赖闭包未证实 | 22 | 33.63分钟 |
| 本轮业务夹具缺失 | 2 | 2.84分钟 |
| 历史未执行 | 3 | 0.00分钟 |
| normal 分片无精确历史 | 14 | 57.71分钟 |

<details>
<summary>剩余 115 个保守执行项完整清单与原因</summary>

| 执行项 | 原因 |
| --- | --- |
| `test-agent-comfy-availability-guard.mjs` | 历史失败，须先成功重采 |
| `test-agent-comfy-policy-confirm.mjs` | 旧 schema2，须成功重采 |
| `test-agent-conversation-media-recovery.mjs` | 旧 schema2，须成功重采 |
| `test-agent-cost-limit-browser.mjs` | 历史失败，须先成功重采 |
| `test-agent-ctx-planning-entry.mjs` | 历史失败，须先成功重采 |
| `test-agent-ctx-source-dimensions.mjs` | 旧 schema2，须成功重采 |
| `test-agent-derived-geometry.mjs` | 历史失败，须先成功重采 |
| `test-agent-derived-local-chain.mjs` | 历史失败，须先成功重采 |
| `test-agent-derived-registry.mjs` | 历史失败，须先成功重采 |
| `test-agent-dev-checkpoint.mjs` | 旧 schema2，须成功重采 |
| `test-agent-event-language.mjs` | 无历史成功记录 |
| `test-agent-execution-local-scope.mjs` | 旧 schema2，须成功重采 |
| `test-agent-field-length-schema.mjs` | 旧 schema2，须成功重采 |
| `test-agent-goalrun-ui.mjs` | 历史失败，须先成功重采 |
| `test-agent-h3-full-rework.mjs` | 旧 schema2，须成功重采 |
| `test-agent-local-vision-capabilities.mjs` | 历史失败，须先成功重采 |
| `test-agent-media-ui.mjs` | 历史失败，须先成功重采 |
| `test-agent-multi-chain.mjs` | 已采集，依赖闭包未证实；Vite 模块图为空 |
| `test-agent-multi-native-pixels.mjs` | 历史失败，须先成功重采 |
| `test-agent-multi-preset.mjs` | 旧 schema2，须成功重采 |
| `test-agent-p18-g2-ui.mjs` | 历史失败，须先成功重采 |
| `test-agent-p19-design-ui.mjs` | 历史失败，须先成功重采 |
| `test-agent-p19-layout-ui.mjs` | 历史失败，须先成功重采 |
| `test-agent-p19-titles-ui.mjs` | 历史失败，须先成功重采 |
| `test-agent-p19-uiint-browser.mjs` | 历史失败，须先成功重采 |
| `test-agent-p19-uiint2-review.mjs` | 历史失败，须先成功重采 |
| `test-agent-paid-ui.mjs` | 历史失败，须先成功重采 |
| `test-agent-planreq-entry.mjs` | 历史失败，须先成功重采 |
| `test-agent-run-detail-integrity.mjs` | 无历史成功记录 |
| `test-agent-run-store-performance.mjs` | 旧 schema2，须成功重采 |
| `test-agent-svg-draw.mjs` | 无历史成功记录 |
| `test-agent-text-only-task-scope.mjs` | 历史失败，须先成功重采 |
| `test-agent-user-call-limits.mjs` | 历史失败，须先成功重采 |
| `test-agent-video-plan-options.mjs` | 历史失败，须先成功重采 |
| `test-agent-workbench-tools.mjs` | 旧 schema2，须成功重采 |
| `test-board-agent-cold-storage-ui.mjs` | 历史失败，须先成功重采 |
| `test-board-save-perf.mjs` | 旧 schema2，须成功重采 |
| `test-build-app-dist.mjs` | 旧 schema2，须成功重采 |
| `test-canvas-subscription-regressions.mjs` | 历史失败，须先成功重采 |
| `test-capability-meta.mjs` | 历史失败，须先成功重采 |
| `test-codex-recovery-cancel.mjs` | 旧 schema2，须成功重采 |
| `test-comfy-controls-ui.mjs` | 历史失败，须先成功重采 |
| `test-comfy-local-recovery-ui.mjs` | 已采集，依赖闭包未证实；Node/加载器未完整上报 |
| `test-comfy-node-display.mjs` | 已采集，依赖闭包未证实；Node/加载器未完整上报 |
| `test-comfy-text-mapping-ui.mjs` | 历史失败，须先成功重采 |
| `test-director-audio-title-render.mjs` | 已采集，依赖闭包未证实；外部解释器无法证明完整采集：powershell.exe；外部解释器无法证明完整采集：rustc |
| `test-editing-export-title-gate.mjs` | 旧 schema2，须成功重采 |
| `test-image-continuity.mjs` | 历史失败，须先成功重采 |
| `test-image-upload.mjs` | 历史失败，须先成功重采 |
| `test-integ-cache-persist.mjs` | 已采集，依赖闭包未证实；Node/加载器未完整上报；派生 Node 未继承依赖钩子；派生 Node 缺少上报 |
| `test-integ-compiled-access.mjs` | 已采集，依赖闭包未证实；Node/加载器未完整上报；派生 Node 未继承依赖钩子；派生 Node 缺少上报 |
| `test-integ-compiled-driver.mjs` | 已采集，依赖闭包未证实；Node/加载器未完整上报；派生 Node 未继承依赖钩子；派生 Node 缺少上报 |
| `test-integ-compiled-fingerprint.mjs` | 已采集，依赖闭包未证实；Node/加载器未完整上报 |
| `test-local-mcp-http.mjs` | 已采集，依赖闭包未证实；外部解释器无法证明完整采集：rustc |
| `test-local-mcp-runtime.mjs` | 旧 schema2，须成功重采 |
| `test-local-mcp.mjs` | 旧 schema2，须成功重采 |
| `test-media-process.mjs` | 旧 schema2，须成功重采 |
| `test-p13-integration-runtime.mjs` | 本轮业务夹具缺失 |
| `test-p14-integ-runner.mjs` | 已采集，依赖闭包未证实；Node/加载器未完整上报；派生 Node 未继承依赖钩子；派生 Node 缺少上报 |
| `test-p16-bundle-check.mjs` | 旧 schema2，须成功重采 |
| `test-p16-integ-output.mjs` | 已采集，依赖闭包未证实；esbuild 执行失败 |
| `test-p16-integ-runner.mjs` | 已采集，依赖闭包未证实；Node/加载器未完整上报；派生 Node 未继承依赖钩子；派生 Node 缺少上报 |
| `test-p18-integ-deps.mjs` | 已采集，依赖闭包未证实；派生 Node 未继承依赖钩子；派生 Node 缺少上报 |
| `test-p18-integ-outside.mjs` | 已采集，依赖闭包未证实；派生 Node 未继承依赖钩子；派生 Node 缺少上报 |
| `test-p18-w4-panels.mjs` | 已采集，依赖闭包未证实；vite 已加载但没有完整采集入口 |
| `test-p18-w4-registration.mjs` | 旧 schema2，须成功重采 |
| `test-p18-w4-startup.mjs` | 已采集，依赖闭包未证实；vite 已加载但没有完整采集入口 |
| `test-p19-integ-cache-size.mjs` | 已采集，依赖闭包未证实；Node/加载器未完整上报；派生 Node 未继承依赖钩子；派生 Node 缺少上报 |
| `test-parts-box-lock-runtime.mjs` | 旧 schema2，须成功重采 |
| `test-parts-cross-origin.mjs` | 旧 schema2，须成功重采 |
| `test-parts-fingerprint.mjs` | 旧 schema2，须成功重采 |
| `test-parts-nomask-fill.mjs` | 旧 schema2，须成功重采 |
| `test-parts-p6b-suite.mjs` | 已采集，依赖闭包未证实；Vite 模块图为空 |
| `test-parts-pdf-layers.mjs` | 历史未执行 |
| `test-parts-ready-compat.mjs` | 旧 schema2，须成功重采 |
| `test-parts-text-groups.mjs` | 历史未执行 |
| `test-poster-initialization.mjs` | 已采集，依赖闭包未证实；Node/加载器未完整上报 |
| `test-proxy-core.mjs` | 旧 schema2，须成功重采 |
| `test-psd-export-ui.mjs` | 已采集，依赖闭包未证实；vite 已加载但没有完整采集入口 |
| `test-stk-agent-titles-ui.mjs` | 历史失败，须先成功重采 |
| `test-svg-draw-budget.mjs` | 无历史成功记录 |
| `test-svg-draw-ui.mjs` | 无历史成功记录 |
| `test-svg-draw.mjs` | 无历史成功记录 |
| `test-vector-continuous-gradient-real.mjs#shard-1-of-10` | normal 分片无精确历史 |
| `test-vector-continuous-gradient-real.mjs#shard-2-of-10` | normal 分片无精确历史 |
| `test-vector-continuous-gradient-real.mjs#shard-3-of-10` | normal 分片无精确历史 |
| `test-vector-continuous-gradient-real.mjs#shard-4-of-10` | normal 分片无精确历史 |
| `test-vector-continuous-gradient-real.mjs#shard-5-of-10` | normal 分片无精确历史 |
| `test-vector-continuous-gradient-real.mjs#shard-6-of-10` | normal 分片无精确历史 |
| `test-vector-continuous-gradient-real.mjs#shard-7-of-10` | normal 分片无精确历史 |
| `test-vector-continuous-gradient-real.mjs#shard-8-of-10` | normal 分片无精确历史 |
| `test-vector-continuous-gradient-real.mjs#shard-9-of-10` | normal 分片无精确历史 |
| `test-vector-continuous-gradient-real.mjs#shard-10-of-10` | normal 分片无精确历史 |
| `test-vector-draft-perf.mjs` | 旧 schema2，须成功重采 |
| `test-vector-optimize-visual-scan.mjs#shard-1-of-4` | normal 分片无精确历史 |
| `test-vector-optimize-visual-scan.mjs#shard-2-of-4` | normal 分片无精确历史 |
| `test-vector-optimize-visual-scan.mjs#shard-3-of-4` | normal 分片无精确历史 |
| `test-vector-optimize-visual-scan.mjs#shard-4-of-4` | normal 分片无精确历史 |
| `test-vector-parts-vision-runtime.mjs` | 本轮业务夹具缺失 |
| `test-vector-rebuild-dpi.mjs` | 已采集，依赖闭包未证实；Node/加载器未完整上报；vite 已加载但没有完整采集入口；vite 未完成上报 |
| `test-vector-rebuild-media.mjs` | 旧 schema2，须成功重采 |
| `test-vector-rebuild-svg.mjs` | 旧 schema2，须成功重采 |
| `test-vector-rebuild-ui.mjs` | 历史失败，须先成功重采 |
| `test-vector-reference-projective-faces.mjs` | 旧 schema2，须成功重采 |
| `test-vector-reference-redraw-budget.mjs` | 旧 schema2，须成功重采 |
| `test-vector-structure-optimize-fallback-ui.mjs` | 历史失败，须先成功重采 |
| `test-vector-structure-optimize-ui.mjs` | 历史未执行 |
| `test-vector-structured-perf.mjs` | 旧 schema2，须成功重采 |
| `test-vector-structured-text-browser.mjs` | 已采集，依赖闭包未证实；vite 已加载但没有完整采集入口 |
| `test-vector-structured-text-fallback-cache.mjs` | 旧 schema2，须成功重采 |
| `test-vector-structured-width-perf.mjs` | 旧 schema2，须成功重采 |
| `test-vector-svg-structure.mjs` | 旧 schema2，须成功重采 |
| `test-vector-text-plan.mjs` | 旧 schema2，须成功重采 |
| `test-vector-vspeed-timings.mjs` | 旧 schema2，须成功重采 |
| `test-parts-pdf-font-fallback.mjs#native` | 旧 schema2，须成功重采 |

</details>

逐项结构化版本见 [remaining-conservative.json](remaining-conservative.json)。

模拟只读原缓存，在受限 G 盘源码快照还原基线；没有修改真实 src 或 policy。三种改动分别为 stickerWorkflow.ts 的已有 gap 16→17、results-cache.mjs 的外围注释、pixel-worker 的 timeout 增加 1ms。使用生产 createPlan、fingerprint、explainCache、estimatePlan，与 CLI 的 --explain-cache/--estimate 共用判定。

先对已有成功且完整性可复用的真实记录归一化指纹，避免任务目录、旧日志缺失和算法升级淹没单文件比较；失败、未执行、禁止缓存和旧报告版本绝不改为成功或完整。日志存在性载体明确写“仅模拟”；case 文件仅在原 SHA256 匹配时恢复。未复制业务夹具、src-tauri 或构建产物，缺失状态固定且另列。它是输入失效投影，不是测试通过证据；旧缓存直接冷读另列。

前后共用原始历史权重，命中项估时归零，保留依赖、并发、前置构建及条件命中。提供缓存含 full 分片，14 个 normal 执行项缺匹配成功记录；不能把这部分固有冷跑归因于本轮采集算法。固定三种改动不改变发现或导入结构，可复用完整计划描述；每次仍重新读取输入计算生产指纹，单项 timeout 再由生产 createPlan 求值。

复现命令：node scripts/qa/benchmark-invalidation.mjs --after-results=work/build-cache/stk5-speed/validated-results.json。完整过程在任务缓存 simulation/reports，紧凑结果见 [simulation.json](simulation.json)。

## 串行道：只分析，不改并发

下列收益是可移出串行的历史工作量上界，实际墙钟还取决于并行池容量；逐项文件行号与 74 项串行清单在 baseline.json。

| 候选 | 端口 / TEMP / 共享文件核对 | 工作量上界 |
| --- | --- | ---: |
| 六项 Agent 静态误判 | comfy-policy-confirm、conversation-media-recovery、dev-checkpoint、execution-local-scope、field-length-schema、h3-full-rework：无监听；agentEvidenceDir/mkdtemp 输出独立，夹具只读；git/index 在随机 repo。原检查误判同一行只读路径或 .cargo 字符串，可安全解除误判 | 16.08秒 |
| workbench-tools | 无端口，输出独立，无性能断言，仅名字命中 bench | 0.38秒 |
| multi-preset | 已服从分配端口，但强制固定 cache/TEMP/Vite；先隔离后才可并行 | 14.88秒 |
| p5b-suite | 单个分配端口、逐子项 evidence、dist 只读；须先去掉公共 work/build-cache/tmp TEMP | 7.41分钟 |
| canvas-subscription 聚合 | 当前 89 子项无串行叶子；单端口、私有 Vite/输出。须处理 worktree hook 固定 cache；历史本身失败，不能作并行通过证据 | 17.72分钟 |

p6b/p6c/cross-origin 使用 PORT 和 PORT+1，p18-deps 内部四路，需要端口块分配后再讨论并行。selection、p10d3、group-toolbar、vspeed、perf 含真实计时或固定缓存，继续独占。本轮没有调整 lane、jobs、browserJobs、分片数量、serialModules 或 parallelModules。

## 测试与断言

git grep 匹配 run-p13-integ / integ-cache / explain-cache 的 11 项既有测试全部退出 0。另加编译访问/编译指纹两项、新增两项、十项真实 TS、四项真实虚拟资源、两项实际 Vite 放大测试和四项业务冒烟，最终 35 项通过；逐项退出码、分轮环境和日志见 [tests.json](tests.json)。所有测试串行编排，normal，外层 maxParallel=1。

初轮外层耗时表路径不在拟真子项目内，触发既有路径保护；清除无关变量后仅复跑失败项，保护断言未放宽。中途 watcher 修复曾出现两个失败，补齐 Windows 异步来源和 p18 播种字段后相关两项均通过，保留失败日志。资源上限分层后复跑 p14 和指纹边界；最后把前置构建、端口、启动排队和生产者状态原样移入核心后，再复跑全部11项既有驱动测试与新指纹边界，共12项均退出0。最终核心包含完整启动协议。新依赖反例最终 23 项全部通过。

两项业务冒烟退出 1，均确认为本工作区未复制的夹具：

- test-p13-integration-runtime.mjs：缺 work/build-cache/parts-fixtures/real-20261106/job.fixture.json。
- test-vector-parts-vision-runtime.mjs：缺 work/build-cache/parts-fixtures/autumn-poster-screenshot.png，404 内容无法解码，随后页面等待超时。

需要 Claude 回主仓补跑这两项，并在合入后完成首次整套冷跑。本轮未跑整套、真实 GPU、ComfyUI、OCR、网络或付费模型，没有启动、重启或停止 MOMO。

没有降低、删除或放宽既有断言。四个既有测试的改动理由：

| 文件 | 改动及同等强度依据 |
| --- | --- |
| test-p13-integ-driver.mjs | normal + list-structure；配置、完整清单、所有分片、生产者次序、分组、非零码、Rust 输入保护断言原样保留；新增用例对照完整计划合同 |
| test-p14-integ-runner.mjs | 仅真实分片配置展开检查用 hashInputs:false；仍检查 normal/full 两档连续且唯一的全部分片，运行/调度/缓存/失败分类断言原样保留 |
| test-p18-integ-deps.mjs | 手工播种的边界记录和隔离目录同步保留新 directoryNames / fixtureCollection；仍检查真实依赖修改失效和无关产品源码命中，原断言不变 |
| test-integ-cache-persist.mjs | 临时目录服从 MOMO_QA_CACHE，避免写固定 stk4 路径；并发快照和待保存标记断言原样保留 |

## 修改文件

- 驱动：scripts/run-p13-integ.mjs。
- 原 QA：deps-hook.mjs、p13-integ-policy.mjs、p18-integ-discovery.mjs。
- 新 QA：integ-inputs.mjs、integ-execution.mjs、integ-execution-policy.mjs、integ-cache-io.mjs、integ-report.mjs、integ-schedule.mjs、benchmark-invalidation.mjs。
- 既有测试为上表四项；新增 test-integ-driver-fingerprint.mjs、test-integ-deps-coverage.mjs。
- 证据为本目录 README、量化、模拟、逐项测试与两份新反例汇总。

## 清理与最终核对

已删除本轮 15 个项目副本/临时产物目录（含 simulation/before、after 与各轮测试临时项目），27,806 个文件，逻辑大小 952.81 MiB；链接点 0 个。删除前检查最终绝对路径位于本任务根内，删除后目标均不存在，共享 node_modules 顶层条目数 27→27。原 results-real.json、seq-durations.json、只读夹具、共享依赖缓存和审查证据保留；详见 [cleanup.json](cleanup.json)。

最终17个代码文件 node --check 和 git diff --check 均退出0；HEAD仍为任务基线，src/src-tauri/排除表/AGENTS无改动。所有驱动进程已有退出结果；QA 3660–3699 范围收尾无监听。17个工作区代码文件与最终模拟快照在清理前逐字节一致；原缓存/时长表/原清单哈希未改变。详见 [verification.json](verification.json)。
