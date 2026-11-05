# P11-W2 旧拆件回归

已执行全部26个旧脚本：12个退出0，14个退出1。14个当前失败项均做780fb66对照；其中P6c baseline原suite真实退出124，未改为通过。

分类：7个基线同因既有失败，3个基线通过的本次有意行为差异，3个有意差异与基线另有失败的混合项，1个基线suite超时项（未结束子命令另行补跑通过）。

| 脚本 | 当前退出码/日志 | 基线退出码/日志 | 分类 |
|---|---:|---:|---|
| scripts/test-parts-assemble.mjs | [0](./regression-logs/2026-11-05T11-17-49-589Z/current-test-parts-assemble.log) | — | 通过 |
| scripts/test-parts-clean.mjs | [1](./regression-logs/2026-11-05T11-17-49-589Z/current-test-parts-clean.log) | [1](./regression-logs/2026-11-05T11-17-49-589Z/baseline-test-parts-clean.log) | 既有失败（基线同因） |
| scripts/test-parts-cross-origin.mjs | [0](./regression-logs/2026-11-05T11-17-49-589Z/current-test-parts-cross-origin.log) | — | 通过 |
| scripts/test-parts-detect.mjs | [1](./regression-logs/2026-11-05T11-17-49-589Z/current-test-parts-detect.log) | [1](./regression-logs/2026-11-05T11-17-49-589Z/baseline-test-parts-detect.log) | 既有失败（基线同因） |
| scripts/test-parts-export.mjs | [0](./regression-logs/2026-11-05T11-17-49-589Z/current-test-parts-export.log) | — | 通过 |
| scripts/test-parts-fingerprint.mjs | [1](./regression-logs/2026-11-05T11-17-49-589Z/current-test-parts-fingerprint.log) | [1](./regression-logs/2026-11-05T11-17-49-589Z/baseline-test-parts-fingerprint.log) | 既有失败（基线同因） |
| scripts/test-parts-mask.mjs | [1](./regression-logs/2026-11-05T11-17-49-589Z/current-test-parts-mask.log) | [1](./regression-logs/2026-11-05T11-17-49-589Z/baseline-test-parts-mask.log) | 既有失败（基线同因） |
| scripts/test-parts-text-color.mjs | [0](./regression-logs/2026-11-05T11-17-49-589Z/current-test-parts-text-color.log) | — | 通过 |
| scripts/test-parts-text-sheet.mjs | [0](./regression-logs/2026-11-05T11-17-49-589Z/current-test-parts-text-sheet.log) | — | 通过 |
| scripts/test-parts-text-vector.mjs | [0](./regression-logs/2026-11-05T11-17-49-589Z/current-test-parts-text-vector.log) | — | 通过 |
| scripts/test-quick-elements.mjs | [1](./regression-logs/2026-11-05T11-17-49-589Z/current-test-quick-elements.log) | [0](./regression-logs/2026-11-05T11-17-49-589Z/baseline-test-quick-elements.log) | 本次有意行为差异 |
| scripts/test-parts-core-perf-runtime.mjs | [1](./regression-logs/2026-11-05T11-17-49-589Z/current-test-parts-core-perf-runtime.log) | [1](./regression-logs/2026-11-05T11-17-49-589Z/baseline-test-parts-core-perf-runtime.log) | 既有失败（基线同因） |
| scripts/test-parts-mask-runtime.mjs | [1](./regression-logs/2026-11-05T11-17-49-589Z/current-test-parts-mask-runtime.log) | [0](./regression-logs/2026-11-05T11-17-49-589Z/baseline-test-parts-mask-runtime.log) | 本次有意行为差异 |
| scripts/test-parts-p9a-runtime.mjs | [1](./regression-logs/2026-11-05T11-17-49-589Z/current-test-parts-p9a-runtime.log) | [0](./regression-logs/2026-11-05T11-17-49-589Z/baseline-test-parts-p9a-runtime.log) | 本次有意行为差异 |
| scripts/test-parts-panel-perf-runtime.mjs | [0](./regression-logs/2026-11-05T11-17-49-589Z/current-test-parts-panel-perf-runtime.log) | — | 通过 |
| scripts/test-parts-perf-runtime.mjs | [0](./regression-logs/2026-11-05T11-17-49-589Z/current-test-parts-perf-runtime.log) | — | 通过 |
| scripts/test-parts-pixel-worker.mjs | [0](./regression-logs/2026-11-05T11-17-49-589Z/current-test-parts-pixel-worker.log) | — | 通过 |
| scripts/test-parts-popover-runtime.mjs | [0](./regression-logs/2026-11-05T11-17-49-589Z/current-test-parts-popover-runtime.log) | — | 通过 |
| scripts/test-parts-recognition-runtime.mjs | [1](./regression-logs/2026-11-05T11-17-49-589Z/current-test-parts-recognition-runtime.log) | [1](./regression-logs/2026-11-05T11-17-49-589Z/baseline-test-parts-recognition-runtime.log) | 既有失败（基线同因） |
| scripts/test-parts-svg-text-runtime.mjs | [0](./regression-logs/2026-11-05T11-17-49-589Z/current-test-parts-svg-text-runtime.log) | — | 通过 |
| scripts/test-parts-text-sheet-runtime.mjs | [0](./regression-logs/2026-11-05T11-17-49-589Z/current-test-parts-text-sheet-runtime.log) | — | 通过 |
| scripts/test-parts-text-vector-runtime.mjs | [1](./regression-logs/2026-11-05T11-17-49-589Z/current-test-parts-text-vector-runtime.log) | [1](./regression-logs/2026-11-05T11-17-49-589Z/baseline-test-parts-text-vector-runtime.log) | 既有失败（基线同因） |
| scripts/test-quick-elements-runtime.mjs | [1](./regression-logs/2026-11-05T11-17-49-589Z/current-test-quick-elements-runtime.log) | [1](./regression-logs/2026-11-05T11-17-49-589Z/baseline-test-quick-elements-runtime.log) | 有意差异与基线另有失败 |
| scripts/test-parts-p5b-suite.mjs | [1](./regression-logs/2026-11-05T11-17-49-589Z/current-test-parts-p5b-suite.log) | [1](./regression-logs/2026-11-05T11-17-49-589Z/baseline-test-parts-p5b-suite.log) | 有意差异与基线另有失败 |
| scripts/test-parts-p6b-suite.mjs | [1](./regression-logs/2026-11-05T11-17-49-589Z/current-test-parts-p6b-suite.log) | [1](./regression-logs/2026-11-05T11-17-49-589Z/baseline-test-parts-p6b-suite.log) | 有意差异与基线另有失败 |
| scripts/test-parts-p6c-suite.mjs | [1](./regression-logs/2026-11-05T11-17-49-589Z/current-test-parts-p6c-suite.log) | [124](./regression-logs/2026-11-05T11-17-49-589Z/baseline-test-parts-p6c-suite.log) | 基线suite超时；末两子项补跑通过 |

有意变化对应四处旧断言：

- test-quick-elements.mjs：第25行旧要求gpt-image-2 background=transparent，当前有意不发送该参数（undefined）；baseline退出0。
- test-parts-mask-runtime.mjs：第33行旧脚本在full-bleed提示条点不抠底后继续找矩形；新none语义立即隐藏该条，第二次点击超时。不是模型灰色说明。baseline8组通过。
- test-parts-p9a-runtime.mjs：第77行旧title要求已有部件清空，当前改为重新框选、保留已锁定件；baseline退出0。
- test-quick-elements-runtime.mjs：第107行旧要求已有计划再次本地检测必须拒绝；当前允许重框选保留锁框。baseline该断言通过，但整体后来因嵌套text-vector缺contrast基准退出1。

既有失败与suite明细：

- test-parts-clean.mjs：当前与780fb66均缺p9b/r2/before/source/src/core/partsClean.ts冻结历史源码。
- test-parts-detect.mjs：当前与780fb66均缺work/build-cache/parts-fixtures/real-sheet-fWN2EE.png等未入库实图。
- test-parts-fingerprint.mjs：当前与780fb66均把HEAD中的imageFingerprint重导出语句送入new Function，SyntaxError: Unexpected token export。
- test-parts-mask.mjs：当前与780fb66均缺parts-fixtures/redraws/manifest.json；此前纯像素检查有通过记录，但脚本整体未通过。
- test-parts-core-perf-runtime.mjs：资源补齐后两侧约17s正常执行全部流程，均缺p10c1/core-perf-before.json；早期缺skills/integrations尝试不计此项。
- test-parts-recognition-runtime.mjs：当前与780fb66均缺parts-fixtures/real-sheet-fWN2EE.png。
- test-parts-text-vector-runtime.mjs：两侧完成前11条文字检查后均缺p5b/before/contrast-runtime/contrast.json。
- test-parts-p5b-suite.mjs：当前包含透明参数/已有计划旧断言差异；两侧另有text-vector缺contrast、planar缺dock-center/r2/u2-baseline/results.json。双方tsc/build通过。
- test-parts-p6b-suite.mjs：当前包含透明参数/已有计划旧断言差异；两侧另有detect/screenshot缺真实夹具、text-vector缺contrast。双方tsc/build/cross-origin通过。
- test-parts-p6c-suite.mjs：当前包含上述有意差异与缺contrast/dock基准；baseline在180秒deadline于popover处自行退出124。原124保留，末两子命令单独续跑均退出0。当前poster-psd原共享cache EPERM为运行器缺陷，改授权G缓存后补跑退出0；baseline修正后同项退出0。双方tsc/build通过。

P6c基线续跑仅执行原deadline时未结束的popover与poster-overlay，分别20.943s/2.955s退出0；当前PSD子命令安全缓存补跑退出0。原suite退出码与原始日志保留，没有把partial算完整通过。

资源与源码：最终IPv6/IPv4的1432均ECONNREFUSED；当前src共802份文件hash匹配启动快照，26份旧测试原文件hash保持不变。

运行基础设施：workspace内约21MB源码/QA快照；baseline取780fb66 Git对象归档，无checkout/仓库或node_modules复制。node_modules仅共享依赖junction。所有临时/构建/输出/旧截图均留在本workspace work/build-cache/p11-w2。Vite API/CLI/build使用configLoader runner、G盘cacheDir并忽略work/docs/src-tauri监听。MOMO_QA_PORT/QA_PORT为1432，两个Python变量显式指定；未全局注入QA_URL。单HTTP后续脚本固定127.0.0.1:1432，已执行的cross-origin双服务器及current overlay旧随机端口运行照实保留，没有重跑来改写历史。

快照只调整缓存/输出、Vite启动、固定测试端口，未改生产或旧断言。脚本哈希及替换明细在regression.json；完整suite子命令文本日志已复制进regression-logs，截图只留cache。早期归档/缺资源/共享缓存拒绝记录属于运行器问题，见infraAttempts、regression-interrupted.log及regression-infra-*.json。
