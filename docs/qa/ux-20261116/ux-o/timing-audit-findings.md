# 只读计时门核对

未重测；未改源码/策略/测试。当前lane按 `scriptClosure + auditResources + testOverrides + testExecutionPolicy` 只读计算。

历史来源：`G:/Project/momo智能画布/work/build-cache/ux-final/regression3.log`；本仓 `work/seq-durations.json` 缺失。对应summary已被后续run覆盖，未用于旧run的门内计时证明。

| 文件:行 | 门原文 | 语义 | 当前lane/已有独占 | 历史整项耗时（非门内实测） | 建议 |
|---|---|---|---|---|---|
| scripts/test-agent-conversation-diagnostics.mjs:35 | `d.blockingFailures[0].evidence.text.length<=240` | 诊断证据字符串长度，不是时间 | cpu | 1752ms / log:659 | 不加性能独占 |
| scripts/test-agent-panel-layout.mjs:226 | `video.duration <= 0` | 媒体有有限正时长，不是执行耗时；221/228 的6秒为解码/寻帧等待超时 | browser | 25178ms / log:253 | 不因媒体时长加性能独占 |
| scripts/test-agent-run-main-thread.mjs:74 | `report.waitingLongtaskMaxMs<=200` | 浏览器主线程longtask及消息接收耗时 | browser | 3235ms / log:440 | 建议性能独占 |
| scripts/test-agent-run-main-thread.mjs:74 | `report.maximumMs.receive<=300` | 浏览器主线程longtask及消息接收耗时 | browser | 3235ms / log:440 | 建议性能独占 |
| scripts/test-agent-video-duration-text-group.mjs:23 | `Number(v.duration)<=15` | 视频时长参数范围4–15秒，不是测试耗时 | cpu | 1749ms / log:600 | 不加性能独占 |
| scripts/test-blur-sharpen.mjs:92 | `metrics.large.medianMs <= 1500` | 真实像素处理耗时median | cpu | 6489ms / log:187 | 建议性能独占 |
| scripts/test-board-save-perf.mjs:39 | `Math.max(...r.syncMs)<=50` | 真实同步保存阻塞50ms软目标，仅写withinTarget报告（harness:47无assert） | serial / 计时/性能测量独占 | 1655ms / log:950 | 已按perf名称独占 |
| scripts/test-canvas-drag-perf-runtime.mjs:101 | `s.frameMs.p95<=16` | 真实交互处理帧P95 | serial / 计时/性能测量独占 | 28818ms / log:901 | 已按perf名称独占 |
| scripts/test-dev-agent-health.mjs:116 | `p.waitMs<=60000` | decideAgentNext返回的waitMs冷却策略上限；同步测试不实际等待 | cpu | 1679ms / log:483 | 保持cpu，不加性能独占 |
| scripts/test-director-audio-title-render.mjs:107 | `Math.abs(Number(info.format.duration)-(test.expectSeconds??1.7))<.04` | 导出音视频实际时长与piece钟/receipt一致性，不是执行耗时 | serial / 真实环境或原生编译独占 | 20256ms / log:904 | 已因原生编译独占，勿按媒体时长认性能 |
| scripts/test-director-audio-title-render.mjs:107 | `Math.abs(Number(info.format.duration)-receipt.seconds)<.04` | 导出音视频实际时长与piece钟/receipt一致性，不是执行耗时 | serial / 真实环境或原生编译独占 | 20256ms / log:904 | 已因原生编译独占，勿按媒体时长认性能 |
| scripts/test-director-audio-title-render.mjs:108 | `Math.abs(Number(info.format.duration)-receipt.seconds)<.001` | 导出音视频实际时长与piece钟/receipt一致性，不是执行耗时 | serial / 真实环境或原生编译独占 | 20256ms / log:904 | 已因原生编译独占，勿按媒体时长认性能 |
| scripts/test-director-audio-title-render.mjs:108 | `Math.abs(Number(stream.duration)-receipt.seconds)<.002` | 导出音视频实际时长与piece钟/receipt一致性，不是执行耗时 | serial / 真实环境或原生编译独占 | 20256ms / log:904 | 已因原生编译独占，勿按媒体时长认性能 |
| scripts/test-enhance-seedvr.mjs:455 | `r.warmup.executionMs<120000` | 438–455覆写performance.now()+900000验证慢回传不计入首次预热；120s为归因合同 | browser | 22080ms / log:237 | 保持browser，不加性能独占 |
| scripts/test-enhance-vector-precheck.mjs:19 | `row.elapsedMs<30_000` | 真实预检elapsedMs，约束火星/地铁/跳伞三项 | serial / scripts/test-enhance-vector-precheck.mjs：固定缓存/证据目录 | 20642ms / log:905 | 已因固定p15-u7缓存独占；没有门内计时证据，不证明>=5倍余量 |
| scripts/test-enhance-worker.mjs:32 | `result.elapsedMs<30_000` | 实际构建Worker预检elapsedMs<30s；29另有30s回复超时 | browser | 15033ms / log:346 | 总15,033ms>6,000ms，无法以整项上界证明>=5倍余量；建议serial |
| scripts/test-mock-provider-ui.mjs:170 | `Math.abs(video.duration-2)<.25` | 备用样片时长约2秒及尺寸可解码，不是执行耗时 | browser | 66893ms / log:117 | 保持browser，不加性能独占 |
| scripts/test-parts-assembly-cache-runtime.mjs:59 | `result.frames.p95<=16` | 真实输入事件至React提交/布局每显示帧工作时长P95，不含vsync空闲 | serial / 固定 work/build-cache/p11-w6/runtime 及共享生成入口 | 28124ms / log:895 | 已因p11-runtime-harness固定缓存独占 |
| scripts/test-parts-core-perf-runtime.mjs:64 | `row.maxMs<=100` | 真实流程同步阻塞最大值 | serial / 前后计时对照不得与重测试重叠；计时/性能测量独占 | 51101ms / log:889 | 已按perf名称及精确模块独占 |
| scripts/test-parts-font-match-runtime.mjs:195 | `ms<=50` | 真实longtask<=50ms及首次匹配<=15秒 | browser | 149115ms / log:49 | 建议性能独占 |
| scripts/test-parts-font-match-runtime.mjs:196 | `result.performance.firstMatchMs<=15000` | 真实longtask<=50ms及首次匹配<=15秒 | browser | 149115ms / log:49 | 建议性能独占 |
| scripts/test-parts-layer-groups-runtime.mjs:27 | `result.frames.p95<=16` | 真实选层交互处理帧P95 | browser | 17193ms / log:260 | 建议性能独占 |
| scripts/test-parts-ocr-auto-runtime.mjs:98 | `ms<=50` | 字体比较分片实测工作耗时 | browser | 33342ms / log:186 | 建议性能独占 |
| scripts/test-parts-panel-perf-runtime.mjs:100 | `s.frameMs.p95<=16` | 真实面板交互工作帧P95 | serial / 计时/性能测量独占 | 26245ms / log:896 | 已按perf名称独占 |
| scripts/test-parts-perf-runtime.mjs:57 | `result.frameMs.median<=5` | 57行是真实交互帧median/P95；75行inputFingerprint.length<4096是数据长度 | serial / 计时/性能测量独占 | 17191ms / log:906 | 已按perf名称独占；长度不算性能门 |
| scripts/test-parts-perf-runtime.mjs:57 | `result.frameMs.p95<=16` | 57行是真实交互帧median/P95；75行inputFingerprint.length<4096是数据长度 | serial / 计时/性能测量独占 | 17191ms / log:906 | 已按perf名称独占；长度不算性能门 |
| scripts/test-parts-perf-runtime.mjs:75 | `window.perfQA.job().items[0].result.inputFingerprint.length<4096` | 57行是真实交互帧median/P95；75行inputFingerprint.length<4096是数据长度 | serial / 计时/性能测量独占 | 17191ms / log:906 | 已按perf名称独占；长度不算性能门 |
| scripts/test-parts-redraw-parallel-runtime.mjs:22 | `cancel.ms<250` | 真实等待取消结束时间 | browser | 7635ms / log:397 | 建议性能独占 |
| scripts/test-parts-redraw-parallel-runtime.mjs:23 | `modelCancel.ms<250` | 真实等待取消结束时间 | browser | 7635ms / log:397 | 建议性能独占 |
| scripts/test-parts-selection-runtime.mjs:91 | `frameMs.p95<=16` | 真实选择/拖动/多框缩放处理帧P95 | browser | 104452ms / log:71 | 建议性能独占 |
| scripts/test-parts-selection-runtime.mjs:92 | `multiFrameMs.p95<=16` | 真实选择/拖动/多框缩放处理帧P95 | browser | 104452ms / log:71 | 建议性能独占 |
| scripts/test-parts-text-vector-runtime.mjs:104 | `Math.abs(window.fixture.job().items[0].placement.box[0]-x)<.003` | placement.box归一化坐标误差<0.003，不是时间 | browser | 82409ms / log:88 | 保持browser，不加性能独占 |
| scripts/test-parts-undo-steps-runtime.mjs:83 | `ms<=50` | 真实4MB作业撤销键事件至提交/布局及longtask；同83行还有undoPerformance.max<=50未列AST | browser | 99891ms / log:91 | 当前browser，应serial |
| scripts/test-poster-repair-seam.mjs:84 | `metrics.performance.ms<1500` | 真实图像处理performance.ms | browser | 6968ms / log:402 | 建议性能独占 |
| scripts/test-sticker-performance.mjs:32 | `entry.duration <= 200` | 真实浏览器longtask上限 | serial / 计时/性能测量独占 | 11194ms / log:915 | 已按performance名称独占 |
| scripts/test-sticker-performance.mjs:54 | `entry.duration <= 200` | 真实浏览器longtask上限 | serial / 计时/性能测量独占 | 11194ms / log:915 | 已按performance名称独占 |
| scripts/test-vector-auto-hue.mjs:71 | `solids.reduce((n,c)=>n+c.share,0)<=.001` | 纯色残留面积share<=0.001，不是时间 | cpu | 135811ms / log:72 | 保持cpu，不加性能独占 |
| scripts/test-vector-palette-real-runtime.mjs:21 | `row.maxBlocking<=200` | 真实展开调色板/框选统计/缓存回开的主线程longtask maxBlocking | browser | 33965ms / log:156 | 当前browser，应serial |
| scripts/test-vector-reference-redraw-budget.mjs:22 | `final.abortDeliveredAtMs<1000` | 真实运行中abort递送时间，100ms<=elapsed<1000ms | serial / 计时/性能测量独占 | 662ms / log:957 | 已按redraw-budget及exclusive策略独占 |
| scripts/test-vector-structure-optimize-real.mjs:36 | `row.optimizationShare<=.30` | 真实优化阶段占比optimizationShare<=0.30（相对计时门） | browser | 185847ms / log:62 | 建议性能独占 |
| scripts/test-vector-structured-gradient.mjs:98 | `ms<60000` | 真实4096x4096 detectGradientRegions同步执行耗时<60秒 | cpu | 94534ms / log:74 | 总94,534ms>12,000ms，无法以整项上界证明>=5倍余量；建议serial |
| scripts/test-vector-structured-parity.mjs:100 | `elapsed<=30000` | 真实structuredRedraw耗时<=30秒仅写within30s，103行仅console.warn，不阻断退出 | cpu | 222167ms / log:28 | 保持cpu；无需因软目标增加性能独占 |
| scripts/test-vector-structured-stage-cache-bench.mjs:47 | `same.elapsedMs<=2000` | 真实同参数缓存耗时上限 | serial / 计时/性能测量独占 | 182510ms / log:883 | 已按bench名称独占 |

补充：
- `scripts/test-parts-undo-steps-runtime.mjs:83`：`assert.ok(result.undoPerformance.max<=50,JSON.stringify(result.undoPerformance))`。31次以上真实撤销/重做事件采样的最大工作时间；与同一行longTasks.every(ms<=50)并列；serial。
- `scripts/test-enhance-worker.mjs:29`：`setTimeout(()=>reject(Error('构建 Worker 超过30秒没有返回')),30_000)`。实际worker回复时限，包含消息调度与计算；与32行实际预检30秒门一并考虑serial。
- `scripts/test-media-process.mjs:101`：`const exitDeadline = Date.now() + 2000;`。宿主强退后自有子孙进程须在2秒内退出（102轮询、103断言）；93的5秒为子进程启动准备上限；已有原生独占覆盖。
- `scripts/test-persist-preview-runtime.mjs:57`：`deadline = Date.now() + 20000`。等700ms防抖真实持久化完成后再刷新；通用就绪轮询，不是吞吐/性能测量；保持browser。
- `scripts/test-agent-conversation-read-revalidation.mjs:15`：`until=Date.now()+3000; while(rejects.length<2){assert(Date.now()<until)}`。等受控IO调用抵达后注入失败，防测试死等，不是产品性能目标；保持cpu。
- `scripts/test-agent-input-read-revalidation.mjs:15`：`until=Date.now()+3000; while(rejects.length<2){assert(Date.now()<until)}`。同类受控IO测试就绪等待；17行也有3秒wait()；保持cpu。

宽门余量结论：指定日志仅给整项总耗时，无gradientMs/result.elapsedMs；gradient 94534>60000/5，worker 15033>30000/5，precheck20642>30000/5，不能推断>=5倍余量。推荐保守serial，不重测。

补充父代理指定核对：
- `src/core/comfySync/comfySync.test.ts:307`：`Date.now() - t0 < 2000`。当前cpu；regression3.log:157整项6,611ms，超过400ms，未见门内实测，建议serial。
- SeedVR `test-enhance-seedvr.mjs:455`：regression3.log:237整项22,080ms，可作为120,000ms门内耗时上界，余量至少5.43478倍；若归入守卫，可保持browser并发。
- `test-vector-structured-stage-cache-bench.mjs:47`还有相对计时硬门 `tolerance.elapsedMs<=full.elapsedMs*.5`（只在启航夹具要求）；已有bench命名独占。
