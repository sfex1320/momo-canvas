# P11-W1 旧回归最终矩阵

旧脚本28项均已实际执行：16项退出0，12项退出1。退出1保留为实际失败，不能与通过项合并；原因见下表。新增assembly-cache/export-nocanvas由根端最终独立验收：18项+20项共38项通过，见independent-runtime-results.json；组装P95=15.4ms。

| 脚本 | 结果 | 退出码 | 原因或验证范围 |
| --- | --- | --- | --- |
| test-parts-assemble.mjs | 通过 | 0 |  |
| test-parts-assembly-cache-runtime.mjs | 通过（根端独立） | 0 | 18项通过，最终P95=15.4ms |
| test-parts-clean.mjs | 实际失败 | 1 | 缺P9b strict/candidate历史源码快照，HEAD相同 |
| test-parts-core-perf-runtime.mjs | 通过 | 0 | 正确HEAD780fb66 before与当前after均exit0，5流程maxMs=0，heap目标全部true |
| test-parts-cross-origin.mjs | 通过 | 0 |  |
| test-parts-detect.mjs | 实际失败 | 1 | 17项规则通过后缺4张真实总稿，HEAD同缺夹具 |
| test-parts-export-nocanvas.mjs | 通过（根端独立） | 0 | 20项通过，含镜像改名缓存与legacy兼容边界 |
| test-parts-export.mjs | 通过 | 0 |  |
| test-parts-fingerprint.mjs | 实际失败 | 1 | 旧脚本new Function解析现有re-export失败，HEAD相同 |
| test-parts-mask-runtime.mjs | 通过 | 0 |  |
| test-parts-mask.mjs | 实际失败 | 1 | 几何与执行器6组通过后缺redraws/manifest和T6，HEAD同缺夹具 |
| test-parts-p5b-suite.mjs | 实际失败 | 1 | 叶子纯函数/tsc/build通过；runtime→旧vector schema、独立vector、planar缺历史dock结果导致exit1 |
| test-parts-p6b-suite.mjs | 实际失败 | 1 | rules/cross-origin/tsc/build通过；detect/screenshot缺总稿与runtime/vector旧schema导致exit1 |
| test-parts-p6c-suite.mjs | 实际失败 | 1 | cross/export/types/build/popover/poster-overlay通过；旧runtime/vector/planar前置失败；poster-psd初次缓存guard后离线复验exit0 |
| test-parts-p9a-runtime.mjs | 通过 | 0 |  |
| test-parts-panel-perf-runtime.mjs | 通过 | 0 | 5目标全部true；单次勾选仅1行，秒级进度不提交行或父面板 |
| test-parts-perf-runtime.mjs | 实际失败 | 1 | 数值5目标全部true；旧footer disabled门禁与免画布导出要求冲突，实际exit1 |
| test-parts-pixel-worker.mjs | 通过 | 0 |  |
| test-parts-popover-runtime.mjs | 通过 | 0 |  |
| test-parts-recognition-runtime.mjs | 实际失败 | 1 | 缺real-sheet-fWN2EE.png，HEAD相同 |
| test-parts-svg-text-runtime.mjs | 通过 | 0 |  |
| test-parts-text-color.mjs | 通过 | 0 |  |
| test-parts-text-sheet-runtime.mjs | 实际失败 | 1 | 字号/紧框映射修后通过，旧缺字体必须阻断导出断言与降级要求冲突 |
| test-parts-text-sheet.mjs | 通过 | 0 |  |
| test-parts-text-vector-runtime.mjs | 实际失败 | 1 | 旧精确legacy assembly schema断言失败；后续④文字入口要求亦与本轮相冲突 |
| test-parts-text-vector.mjs | 通过 | 0 |  |
| test-photoshop-tiff-runtime.mjs | 通过 | 0 |  |
| test-planar-step-runtime.mjs | 通过 | 0 |  |
| test-quick-elements-runtime.mjs | 实际失败 | 1 | 前置66项后嵌套text-vector旧schema断言失败 |
| test-quick-elements.mjs | 通过 | 0 |  |

所有原始日志、退出码和超时字段见 regression-results/<脚本>/command.log 与 command.json；suite叶子原始commands.json保留在对应redirected-evidence子目录。真实发生的旧断言冲突不标为基线相同；仅detect/mask/clean/recognition缺夹具及fingerprint旧脚本解析失败有HEAD配对。

性能：HEAD780fb66 before与当前core-after均退出0，五流程主线程maxMs均0，所有堆门槛通过；这不是P10历史改前。panel-perf退出0，五目标全部true。ordinary perf120帧中位约0.10ms、最大约0.70ms、GC堆+81,432B、持久化18,377B，数值五目标全部true；末尾旧footer disabled门禁仍实际失败。

历史suite三次类型检查和G盘重定向构建均通过。P5b/P6b/P6c因表中叶子失败整体退出1。planar-ui先通过5项布局后缺dock历史结果，HEAD未跟踪该文件，见regression-planar-baseline-missing.json。P6c的poster-psd缓存guard初次失败后，将node_modules/.cache/poster-qa精确映射G盘任务缓存及动态import后，原脚本纯Node离线复验exit0；见regression-results/test-parts-p6c-suite/poster-psd-retry/command.json，不改原suite退出码或断言。

脚手架诊断记录：初次IPv6残留服务导致端口冲突；HEAD快照首次缺integrations/skills/tsconfig.node，以及cache根等值映射错误导致404/500。已修正后正确core before/after均通过。早期空flows/180秒初始化超时不作为产品失败或有效基线，也未拿来比较。

包装器只改运行环境：所有QA固定1431，cross-origin素材辅助源保持随机第二端口；Vite忽略work/docs/src-tauri，固定依赖预打包；TEMP/TMP/TMPDIR/npm缓存均G盘。实际套件构建命令追加 -- --configLoader runner --outDir G:/Project/momo-wt/p11-w1/work/build-cache/p11-w1/regression-build。没有安装、写node_modules junction、启动原生MOMO、真实收费生成或提交。

旧图片/二进制全部放work/build-cache/p11-w1/regression-artifacts；原171项移动逐个SHA256验证，映射见regression-artifact-moves.json和各命令artifact-mappings-*.json。证据目录只有JSON/日志/文字与根端三张主题PNG。

