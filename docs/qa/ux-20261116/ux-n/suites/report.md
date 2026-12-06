# ux-n suites：第 10–13 条

## 已修改文件

- `scripts/qa/planar-ui.mjs`：不再按转译结果中的 `const measure = () => {` 改写 `SmartCanvas`。按 AST 检查真实 `useCanvasDockLayout` 接线、单个 ResizeObserver、断开清理、无 MutationObserver/面板查询/轮询，并限制测量回调只有首次布局、ResizeObserver、字体加载入口。浏览器用真实 ResizeObserver 派发计数，要求已实际观测且平移/拖动不新增测量；仍核实真实 viewport 和节点确实移动。
- 同脚本按 2026-11-16 项目合同改为：添加坞保持名称、图标和原宽；有空间居中，最小左下条仍冲突时在其右侧留 `--sp-2` 间距并横滚；隐藏操作进入真实“更多”，完整点击放大、缩小、百分比恢复、适应与 Esc。完整三主题 × 1920/1440/1100/800 × 侧栏/生成栏矩阵、下拉、真实命中和几何检查均保留。
- 同脚本去掉对 SysMonitor 的旧 `if (!isTauri) return null;` 字符串改写。当前真实浏览器降级已渲染 RunChips 与 `.sysmon-toggle` 占位，应直接检查真实降级布局。
- `scripts/test-parts-p5b-suite.mjs`：TEMP/TMP/TMPDIR 继承调用方 G 盘任务目录；Vite 缓存明确指向任务根且只扫描本测试入口；逐命令补秒数。
- `scripts/test-parts-p6c-suite.mjs`：npm 缓存继承调用方或落在本套件 G 盘缓存；显式 runner 配置加载，只扫描本套件两张 QA 页。
- `scripts/test-vector-rebuild-ui.mjs`：MOMO_QA_EVIDENCE 优先；集成运行复用驱动已有共享服务，只有独立运行才自建 Vite。

未修改产品、业务门槛、用例数量、skip、预期失败或禁改的集成驱动文件。未提交、推送、启动用户应用、跑整套回归、真实模型、真实夹具或 GPU 测试。所有本轮新产物位于 `work/build-cache/ux-n/suites`，本次进程 TEMP/TMP/TMPDIR 在 `ux-n/tmp`。

## 第 10 条：planar 断言依据与验证

依据：根 AGENTS.md 最上方 2026-11-16 添加坞合同；真实 `SmartCanvas.tsx` 第 467 行调用独立 `useCanvasDockLayout`；该 hook 实测六级左下条、令牌间距、横滚与滞回；`CanvasViewControls.tsx` 提供 `vc-more-pop` 及 `data-action` 操作。SysMonitor 当前浏览器分支保留运行条和占位。

旧测试是测试过期：测量已移出 SmartCanvas；旧图标模式、旧缩放入口与当前用户指定合同相反。没有用新字符串替换旧字符串。

验证：`planar-ui/command-2.json`：完整 186/186，pageErrors=0，exit=0，141.7853413 秒。截图及几何记录在 `planar-ui/`（三主题与 800 窄窗均有）。`p5b-red/after/planar-ui.mjs.log` 也有同一完整矩阵 186 项通过。新增的更严格回调使用 AST 断言已由 p6c 全量再次执行并通过。

早期红记录 `planar-ui/run.log`：旧 SysMonitor 字符串匹配抛未捕获断言，exit=1，5.9932499 秒；已移除该无必要的运行时代码改写。原始脚本副本见 `planar-ui.before.mjs`。

## 第 11 条：套件生命周期

没有添加 `process.exit()`、杀全局进程或用超时当成功。诊断 wrapper 用 async_hooks、getActiveResourcesInfo、getActiveHandles，记录 import 完成、beforeExit 与 exit；延后快照 timer 本身 unref，不制造保活。

- 原 p6c 只跑末项 poster-overlay：exit=0，2.4931207 秒（外层实测见 `p6c-only-red/command.json`；该值以 JSON 为准），结束只有标准输出管道，排除末项 HTTP/浏览器自身残留。
- p5b 完整单跑：MOMO_P13_INTEG=1，独立缓存/证据；实际总耗时 363.9178602 秒，exit=1。10 个阶段全部实际运行；唯一失败是 runtime 嵌套 recognition 读取缺失历史 `work/build-cache/parts-fixtures/real-sheet-fWN2EE.png`；其他阶段包括完整 planar、tsc、BUILD 均 exit=0。BUILD 记录后自然 beforeExit/exit，import-returned 到 exit 约 0.51ms，最终仅标准 IO PipeWrap，无 ChildProcess、Timeout、TCPServerWrap 或 FSEventWrap。见 `p5b-red/run.log`、`command.json`、`after/commands.json`。逐命令时间见 `after/commands-with-times.json`，由新建独占阶段目录 birthtime 至原日志 mtime 计算，含阶段服务准备/关闭和日志写入；保留原始 commands.json，不伪装为原脚本 timer。
- 完整集成等价短多阶段探针：MOMO_P13_INTEG=1 + NODE_OPTIONS --import deps-hook + DEPS_OUT/ROOT/RUN；真实载入 ux-audit，按 p5b 配置开启/关闭服务，再按 p6c 配置开启/关闭服务。38.7587196 秒自然退出 0。关闭瞬间可见的 2681 个 FSEventWrap 和 TCPServerWrap 在约 16ms 内 drain；beforeExit/exit 只剩标准 IO PipeWrap。见 `vite-multistage/command.json`、`run.log`、`deps.jsonl`。
- p6c 完整带 hook 单跑：实际总耗时 375.5604682 秒，exit=1；11 个阶段全部实际执行，唯一失败同样是缺 real-sheet-fWN2EE.png 的嵌套 recognition。planar 完整 186/186，types、poster-psd、popover 27 项、poster-overlay 8 项均 exit=0；build 阶段按现有 helper 合法复用主 Agent 本轮已验 `ux-n/bundle/dist`，没有重做生产构建。末项后 import-returned 到 exit 约 1.06ms，自然 beforeExit/exit；无残留 ChildProcess、Timeout、TCPServerWrap 或 FSEventWrap，只有标准 IO PipeWrap。见 `p6c/command.json`、`after/commands.json`、`run.log`。

最终生命周期结论：两套件均已在这次独立运行中正常自然退出；合计外层实际耗时 739.4783284 秒（12 分 19.478 秒）。聚合出口没有加 process.exit 或强杀，未用限时当通过。共同的过期 planar 运行时源码改写已消除，完整矩阵仍执行。但原先“20 分钟仍不退出”的保活问题本轮未复现，没有找到可归因的永久保活句柄；不能宣称已经定位或修复了该历史挂起根因。仍需主仓以原并发、原环境、原命令运行并在挂起时采集活跃句柄及创建栈，再与这里的自然 exit 快照对比。证据薄摘要为 `lifecycle-summary.json`。

另有具体外层时限风险（不是原先 20 分钟挂起的已证实根因）：`scripts/qa/p13-integ-policy.mjs` 的 `testExecutionPolicy`（约第 89 行）对两个聚合入口都使用默认 300000ms；本次 p5b、p6c 自然完整耗时均超过该门（p6c 已复用共享构建仍超过）。这是独立的超时风险，绝不能据此证明原先 20 分钟挂起的原因。调度器文件属于禁改范围，仅向主 Agent 报告；不增加时限、不改判定、不把未完成计为通过。

早期 `lifecycle-probe.log` 是默认 Vite 无入口约束时扫描全部历史 HTML 后失败、close 顶层 await 未完成的旁支诊断；它不构成完整套件永久保活证据，不拿它冒充根因。

## 第 12 条：Port 1512

来源链：`run-p13-integ.mjs` 默认端口池起于 1510；`qa/integ-execution.mjs` 的 `testEnvironment` 把分配端口写入 MOMO_QA_PORT；`p13-integ-policy.mjs:107` 把 `test-vector-rebuild-ui.mjs` 列入 sharedServers；`qa/integ-execution.mjs:90` 先在该端口启动共享 Vite。旧测试第 143–150 行又用同一个 MOMO_QA_PORT 自建服务，因而 1512 已被它的正确前置服务占用。

测试内改为集成时复用服务，无需改调度器或另选固定段。`vector-shared` 以 21656 实测：同端口二次监听按预期拒绝（RED confirmed），然后修后真实 vector-rebuild UI 子进程 61 项 PASS、0 项 FAIL、exit=0；共享服务父进程自然退出0。子进程约 10.014 秒，完整红/绿探针 13.3451089 秒，以 `vector-shared/command.json` 为准。日志 `child.log`、`run.log`。未修改任何产品或通过换端口掩盖错误。

## 第 13 条 / C 组：仅静态审计，不执行真实夹具

明确结论：未执行 `test-vector-structure-optimize-real.mjs`，不标记 PASS。当前 30% 是硬门，不能因并发失败而调大门槛。建议主仓空闲时对原脚本单项复跑；本轮没有执行真实夹具或 GPU 验收。

完整达标条件：

1. 启航：`real-20261106/assets/1793975966184_gPwZZ1.png`，2 色、gradient=auto、layering=stacked、tolerance=1。结构路径数 ≤12，锚点 ≤3000。
2. 秋日：`autumn-poster-crop.png`，gradient=auto、layering=stacked、tolerance=1。结构路径数 ≤70，锚点 ≤2200。
3. 两张均：优化后 MAE ≤ 优化前 MAE+1；`after.optimization.elapsedMs / after.timings.total ≤ 0.30`。外层 `sessions.run` 的 elapsedMs 只记录，不是另一个门；没有绝对秒数门。
4. 两张均：压缩候选切到 before 的 SVG 必须与未优化规范 SVG 逐字节相同，再切到 after 必须与规范优化 SVG 相同，不得重算；同一结果重复 createReplay 指纹相同；compact 候选通过 validateStructured。
5. 秋日两文字区域“秋日” `[44,210,142,86]`、“限定美好” `[49,291,297,96]`：相对优化前渲染的深色墨迹（RGB 最大通道 <100）保留率各 ≥95%。
6. 秋日两行文字：按棕色填色（r<100、r>1.2g、g>b）命中该区域的路径各恰好一个，边界完全处于各自区域，两个路径 ID 不同，不跨行、不带下方花草。
7. “日”区域 `[130,216]–[181,288]` 内独立浅色填充对象数为0；x=154、y=237/265 两孔位，优化后各 RGB 最小通道 >150，保证仍留孔。
8. compact.parts 中，每个文字区域各恰好一个完全包含、仅一项 compound 棕色 paint 的部件，两个部件 ID 不同。
9. 秋日把首行部件移动 `[3,2]` 后，对其 tolerance=1.2/smoothing=65 局部调节：暖会话与全新会话 SVG 相同，保留位移，未选部件逐项不变。
10. 两张的 before.svg、after.svg、规范 after SVG、规范 before SVG 均在真实 headless Chromium 经 auditSvg 判 ok。最终所有 gates 均 true，任何直接 assert 失败仍失败。

12 路并发影响：该测试 `new StructuredRefitSessions()` 没有注入 parallelFit/createPathOptimizer，本调用路径采用串行 JS 几何/优化；栅格解码渲染走本机 canvas 后端。并发测试竞争 CPU、内存与 native 栅格线程时，不同阶段受到的调度延迟比例不同。门比较的是墙钟占比，分子与分母不会保证乘同一个系数，12 路可能把本来贴近 30% 的占比推过线，不能用“都是变慢所以比例不变”推断。

目前 `testExecutionPolicy` 只把 reference-redraw-budget 标为 timingSensitive/exclusive；structure-optimize-real 未得到该标记，且不在 serialModules。调度可能把它与其他测试重叠，和 AGENTS 的计时/性能项末尾独占意图存在差距。本轮不改禁区，仅给位置。

主仓复跑建议：确认主仓源码静止，使用真实原夹具与原门，停止其他重型验收并用 G 盘现有缓存；显式设置 TEMP/TMP/TMPDIR、MOMO_QA_CACHE、MOMO_QA_OUT、MOMO_QA_EVIDENCE 后，仅运行 `node scripts/test-vector-structure-optimize-real.mjs` 一次。保存完整 real-results.json（特别是 before/after totalMs、optimization.elapsedMs、optimizationShare、全部 gates）、日志、退出码和机器负载。空闲通过只能说明该次单项通过；原并发失败仍保留。若空闲仍失败，按具体失败门处理，不能归因于并发。不得用缩图、关优化、删夹具或新预期失败替代。

## 最终格式与静态检查

`syntax-checks.json` 记录 4 份改动脚本各自 node --check：均 exit=0。初始 before 副本四份均已是全 CRLF，HEAD 索引为全 LF；最终保留初始工作区 CRLF，不引入混合换行。字节计数在 line-endings.json；常规 Git 按仓库 autocrlf 读取，可见最窄业务 diff。

## 验证版本与剩余项

p5b 全量在补充逐命令 timer 和独立扫描/缓存选项前启动，执行时已含 TEMP 继承修复与新 planar 行为断言；后续只有这些低风险套件记录/落点项与更严格 AST 检查发生变化。更严格的最终 planar AST 由之后 p6c 完整运行通过，p6c 本体为最终行为版本，换行统一不改变语义。最终四份脚本的语法检查通过；没有因这些记录改动再重复整套验证。

剩余项分开认定：① 两套件全量业务结果仍 FAIL，均为已明示的缺历史真实识图夹具，未伪造夹具或跳过；② 本轮自然退出已证实，原 20 分钟保活根因未复现、未证实修复，需要主仓原并发场景抓句柄；③ 300s 是另一个调度时限风险，仅报告禁改策略位置；④ C 组真实结构优化没有运行，全部硬门保持，待主仓空闲单项复跑。

## 可清理清单（未执行删除，由主 Agent 统一清理）

仅列本子任务自建构建/缓存，精确路径、文件数、大小与链接数见 `cleanup-candidates.json`：

- `G:\Project\momo-wt\ux-m\work\build-cache\ux-n\suites\p5b-red\dist`（11421871 字节，251 文件，链接 0）
- `G:\Project\momo-wt\ux-m\work\build-cache\ux-n\suites\p5b-red\vite`（14358918 字节，78 文件，链接 0）
- `G:\Project\momo-wt\ux-m\work\build-cache\ux-n\suites\p6c\vite`（14358918 字节，78 文件，链接 0）
- `G:\Project\momo-wt\ux-m\work\build-cache\ux-n\suites\vite-multistage\vite`（14358918 字节，78 文件，链接 0）
- `G:\Project\momo-wt\ux-m\work\build-cache\ux-n\suites\vector-shared\vite`（14358918 字节，78 文件，链接 0）
- `G:\Project\momo-wt\ux-m\work\build-cache\ux-n\tmp\vite-planar`（17570493 字节，85 文件，链接 0）

截图、JSON、log、原始脚本副本与诊断脚本全部保留；不包含主 Agent 的 `ux-n/bundle/dist` 或共享构建报告，不删除任何夹具、其他 Agent 产物。
