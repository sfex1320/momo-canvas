# P11-W1 回归清单与执行边界

本树 HEAD：780fb665d930e01db1b7dcdfb5a5c68e120117e5。旧脚本与断言原样执行，新增 scripts/p11-w1-regression.mjs 仅隔离输出、临时目录及端口/监视配置。全部日志和退出码在 regression-results/<脚本>/command.log 与 command.json。

| 脚本（scripts/） | 运行方式 | 前置条件或输出特征 |
| --- | --- | --- |
| test-parts-assemble.mjs | Node | MOMO_QA_EVIDENCE |
| test-parts-assembly-cache-runtime.mjs | 本轮新回归 | 根端维护，等待完成后覆盖 |
| test-parts-export-nocanvas.mjs | 本轮新回归 | 根端维护，等待完成后覆盖 |
| test-parts-clean.mjs | esbuild + 无端口 Chromium | 缺历史 strict/candidate 源码快照及 redraws 夹具 |
| test-parts-core-perf-runtime.mjs | 自建 Vite | 硬写 P10c1 证据；after 还需 core-perf-before.json |
| test-parts-cross-origin.mjs | 自建双 HTTP + Chromium | 主测试页 1431，跨域素材源需不同的随机端口 |
| test-parts-detect.mjs | Node + 无端口 Chromium | P8 helper 读取 4 张真实总稿；重设 TEMP，由包装器锁回本任务目录 |
| test-parts-export.mjs | Node + @napi-rs/canvas | MOMO_QA_EVIDENCE；无真实 Photoshop |
| test-parts-fingerprint.mjs | Node | 硬写 work/build-cache/qa/p10a；旧基准从 git show HEAD 读取 |
| test-parts-mask-runtime.mjs | 自建 Vite | 硬写 work/build-cache/qa/p10b |
| test-parts-mask.mjs | Node + @napi-rs/canvas | redraws manifest、总稿、T6 notext-p02.png |
| test-parts-p5b-suite.mjs | CLI Vite + 多个叶子 + tsc/build | 重复叶子，硬写历史证据与 TEMP；禁止写 node_modules 缓存 |
| test-parts-p6b-suite.mjs | Vite + 多个叶子 + tsc/build | 重复叶子，原 cacheDir=node_modules/.vite，不允许写该路径 |
| test-parts-p6c-suite.mjs | Vite + 多个叶子 + tsc/build | 重复叶子，原 cacheDir=node_modules/.cache/p6c-vite，不允许写该路径 |
| test-parts-p9a-runtime.mjs | 外部 Vite | /scripts/qa/quick-elements.html |
| test-parts-panel-perf-runtime.mjs | 自建 Vite | 硬写 P10c2 证据与缓存；预先探测端口 |
| test-parts-perf-runtime.mjs | 自建 Vite | 硬写 P10a cache；after 自测当前实现 |
| test-parts-pixel-worker.mjs | 自建 Vite | 硬写 P10c1 证据；真实 module Worker |
| test-parts-popover-runtime.mjs | 外部 Vite | /scripts/qa/quick-elements.html；支持 MOMO_QA_PORT |
| test-parts-recognition-runtime.mjs | 自建 HTTP + Chromium | 缺 real-sheet-fWN2EE.png |
| test-parts-svg-text-runtime.mjs | esbuild + 无端口 Chromium | 浏览器原生文字/SVG 像素几何 |
| test-parts-text-color.mjs | Node | MOMO_QA_EVIDENCE |
| test-parts-text-sheet-runtime.mjs | 自建 HTTP + Chromium | 原生字体；组件、PSD/SVG 输出 |
| test-parts-text-sheet.mjs | Node | 提示词、文字映射、放行规则 |
| test-parts-text-vector-runtime.mjs | 自建 HTTP + Chromium | 组件、PSD/SVG 输出；被 quick-elements-runtime 嵌套调用 |
| test-parts-text-vector.mjs | Node | 文字与矢量几何 |
| test-photoshop-tiff-runtime.mjs | 自建 HTTP + Chromium | 桌面边界桩；被 quick-elements-runtime 嵌套调用 |
| test-planar-step-runtime.mjs | 外部 Vite | /scripts/qa/quick-elements.html |
| test-quick-elements-runtime.mjs | 外部 Vite | 自动嵌套 text-vector-runtime、TIFF、recognition 三脚本 |
| test-quick-elements.mjs | Node | 无输出文件，仅日志 |

清单按文件实际为 26 个 test-parts-*（上表若有遗漏，以 regression-inventory.json 为准）、2 个 quick-elements、TIFF 与 planar，共 30 个。未请求 board-save/canvas-drag/vector-structured 性能脚本不执行。

执行顺序：先无端口规则；其次缺夹具失败与 HEAD 本地快照对照；1431 移交后串行运行 HTTP、外部/自建 Vite 与性能/弹层；最后直接执行历史 suite 并记录其嵌套结果。外部 Vite 使用忽略 **/work/**、**/docs/**、**/src-tauri/** 的独立 QA 配置。不得安装、写 node_modules junction、启动原生 MOMO、真实收费生成或提交。

已确认环境问题：P8 总稿和 redraws/T6 真实夹具不在本树；P9b strict/candidate 历史源码快照也不在本树。fingerprint 旧脚本把 HEAD 中的 sceneComposite/fingerprint.ts 当内联函数，而该文件已改为 re-export，故 new Function 报 Unexpected token export；HEAD 快照同样失败。失败不计作通过。

