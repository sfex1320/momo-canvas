# ux-o 回归调度收尾

已完成策略登记、计时门守卫及独立启动器。最终相关验收均通过；没有未解决的实质问题。没有运行整套回归、提交、推送或启动用户软件。

## 按文件的改动

- `scripts/qa/p13-integ-policy.mjs`：保留全部25条旧override及policyVersion=4；新增18项显式独占（其中2项原本已独占）、3项600000ms时限。文件名正则原样导出；新增有门限、实测及来源的并发例外。
- `scripts/qa/integ-inputs.mjs`：现有import补入timingNamePattern，原正则判断行改为引用；仅这两处必要接线，无其他逻辑改动。
- `scripts/test-integ-timing-lanes.mjs`：TypeScript语法树扫描scripts/test-*.mjs及src/**/*.test.ts，识别断言/检查/门对象中的上限、every样本、常量及反向/相对门。包含22组正例、24组反例、跨行定位、独占覆盖、门限收紧及过期例外自测。并发例外必须给出“门限Nms、实测Mms”和来源，核对当前门限且余量至少5倍。
- `scripts/qa/run-integ-detached.mjs`：detached + unref监视进程，启动就绪后前台退出；归档日志、summary、launcher元数据；活PID互斥、死锁回收及所有权检查。归档与日志exit尾行完成后才释放锁。TEMP/TMP/TMPDIR逐项沿用G盘值，否则回落仓库work/build-cache/tmp，其余环境原样继承。
- `scripts/test-integ-detached-launcher.mjs`：只运行1–2秒假驱动，独立测试锁；验证前台先退出、后台继续、exit=3、stdout/stderr、摘要、元数据、活锁拒绝、死锁竞争、无摘要、环境回落、启动异常与锁所有权。

## 执行环境与边界

工作区：G:/Project/momo-wt/ux-m。所有主执行进程显式设置TEMP/TMP/TMPDIR到work/build-cache/ux-o/tmp；相关测试内部的隔离目录也均在G盘本任务目录。QA端口范围2600–2649，并行检查各自使用2600–2615、2616–2631、2632–2649。无新依赖、外部编码服务或电脑控制。

原有源码基线共2538份，经SHA-256核对，仅策略和integ-inputs两份原文件发生变化；新建文件仅白名单内三份。src/、src-tauri/、业务测试断言/门限、排除与预期失败、其余驱动核心均未改。产品UI与画布格式未变，三主题/窄窗截图不适用。证据：scope-and-policy-check.json。

## 完整计时门识别清单

扫描883个测试，识别33道门，覆盖25个测试。识别器只读源码，不执行测试、不监听端口；最终命令约3秒。下限、等待配置、媒体成品时长、字符串/数组数量及仅写报告的软目标不计入。原始位置与解析值见timing-inventory.json。

| 测试 | 行号 | 门原文 | 处理 / 依据 |
| --- | ---: | --- | --- |
| `test-agent-run-main-thread.mjs` | 74 | `report.waitingLongtaskMaxMs<=200` | 登记独占 |
| `test-agent-run-main-thread.mjs` | 74 | `report.maximumMs.receive<=300` | 登记独占 |
| `test-blur-sharpen.mjs` | 92 | `metrics.large.medianMs <= 1500` | 登记独占 |
| `test-canvas-drag-perf-runtime.mjs` | 101 | `s.frameMs.p95<=16` | 已按名独占 |
| `test-enhance-seedvr.mjs` | 455 | `r.warmup.executionMs<120000` | 登记可并发；executionMs 门限120000ms；regression3.log:237 整项实测22080ms（作为门内耗时保守上界），余量5.43倍；本门另用虚拟时钟区分媒体回传与执行归因。 |
| `test-enhance-vector-precheck.mjs` | 19 | `row.elapsedMs<30_000` | 登记独占 |
| `test-enhance-worker.mjs` | 32 | `result.elapsedMs<30_000` | 登记独占 |
| `test-parts-assembly-cache-runtime.mjs` | 59 | `result.frames.p95<=16` | 登记独占 |
| `test-parts-core-perf-runtime.mjs` | 64 | `row.maxMs<=100` | 已按名独占 |
| `test-parts-font-match-runtime.mjs` | 195 | `ms<=50` | 登记独占 |
| `test-parts-font-match-runtime.mjs` | 196 | `result.performance.firstMatchMs<=15000` | 登记独占 |
| `test-parts-layer-groups-runtime.mjs` | 27 | `result.frames.p95<=16` | 登记独占 |
| `test-parts-ocr-auto-runtime.mjs` | 98 | `ms<=50` | 登记独占 |
| `test-parts-panel-perf-runtime.mjs` | 100 | `s.frameMs.p95<=16` | 已按名独占 |
| `test-parts-perf-runtime.mjs` | 57 | `result.frameMs.median<=5` | 已按名独占 |
| `test-parts-perf-runtime.mjs` | 57 | `result.frameMs.p95<=16` | 已按名独占 |
| `test-parts-redraw-parallel-runtime.mjs` | 22 | `cancel.ms<250` | 登记独占 |
| `test-parts-redraw-parallel-runtime.mjs` | 23 | `modelCancel.ms<250` | 登记独占 |
| `test-parts-selection-runtime.mjs` | 91 | `frameMs.p95<=16` | 登记独占 |
| `test-parts-selection-runtime.mjs` | 92 | `multiFrameMs.p95<=16` | 登记独占 |
| `test-parts-undo-steps-runtime.mjs` | 83 | `result.undoPerformance.max<=50` | 登记独占 |
| `test-parts-undo-steps-runtime.mjs` | 83 | `ms<=50` | 登记独占 |
| `test-poster-repair-seam.mjs` | 84 | `metrics.performance.ms<1500` | 登记独占 |
| `test-sticker-performance.mjs` | 32 | `entry.duration <= 200` | 已按名独占 |
| `test-sticker-performance.mjs` | 54 | `entry.duration <= 200` | 已按名独占 |
| `test-vector-palette-real-runtime.mjs` | 21 | `row.maxBlocking<=200` | 登记独占 |
| `test-vector-reference-redraw-budget.mjs` | 22 | `final.abortDeliveredAtMs<1000` | 已按名独占 |
| `test-vector-structure-optimize-real.mjs` | 36 | `row.optimizationShare<=.30` | 登记独占 |
| `test-vector-structured-gradient-real.mjs` | 49 | `row.elapsedMs<=STACKED_TIME_MAX_MS` | 登记独占 |
| `test-vector-structured-gradient.mjs` | 98 | `ms<60000` | 登记独占 |
| `test-vector-structured-stage-cache-bench.mjs` | 47 | `tolerance.elapsedMs<=full.elapsedMs*.5` | 已按名独占 |
| `test-vector-structured-stage-cache-bench.mjs` | 47 | `same.elapsedMs<=2000` | 已按名独占 |
| `src/core/comfySync/comfySync.test.ts` | 307 | `Date.now() - t0 < 2000` | 登记独占 |

原任务11项之外共发现14项，已逐行列在上表。新增的紧门包括撤销、色板主线程、Comfy正文拒绝和常量形式的真实渐变叠放；组装缓存与矢量预检原已因资源审计独占，补显式登记；其余名称命中的性能/基准测试保持独占。结构优化UI虽无自身计时门，也与其真实优化依赖一起显式独占。

唯一并发例外：SeedVR executionMs门限120000ms，指定regression3.log第237行整项22080ms可作门内耗时保守上界，余量5.4348倍；另有虚拟时钟用于区分媒体回传归因。其余无法证明5倍余量的宽门仍独占：

| 测试 | 门限 | 日志整项耗时与位置 | 处理 |
| --- | --- | --- | --- |
| test-vector-structured-gradient.mjs | <60000ms | 94534ms，regression3.log:74 | 缺门内实测，serial |
| test-enhance-worker.mjs | <30000ms | 15033ms，regression3.log:346 | 无5倍余量依据，serial |
| src/core/comfySync/comfySync.test.ts | <2000ms | 6611ms，regression3.log:157 | serial |
| test-vector-structured-gradient-real.mjs | ≤31531.9824ms（STACKED_TIME_MAX_MS） | 97061ms，regression3.log:73 | serial |

耗时来源为用户指定G:/Project/momo智能画布/work/build-cache/ux-final/regression3.log；本工作区work/seq-durations.json不存在。没有使用已被新运行覆盖的summary来证明旧运行性能。额外候选核对见timing-audit-findings.md/json；waitMs冷却配置、媒体时长和parity软目标均有明确语义依据排除。

## dry-run全部分道 / 时限差异

改前938个执行项，改后940个；新增两个自测，无旧执行项被删除。16项改变lane、3项仅改变timeout，另外919项既有执行项的lane/timeout均相同。原表前9项及结构优化UI全部serial；3项长测试全部600000ms。原始输出dry-run-before.json、dry-run-after.json，机器比较dry-run-diff.json。

| 测试 | lane 改前 → 改后 | timeoutMs 改前 → 改后 |
| --- | --- | --- |
| `src/core/comfySync/comfySync.test.ts` | cpu → serial | 300000 → 300000 |
| `test-agent-run-main-thread.mjs` | browser → serial | 300000 → 300000 |
| `test-blur-sharpen.mjs` | cpu → serial | 300000 → 300000 |
| `test-enhance-worker.mjs` | browser → serial | 300000 → 300000 |
| `test-parts-font-match-runtime.mjs` | browser → serial | 300000 → 300000 |
| `test-parts-layer-groups-runtime.mjs` | browser → serial | 300000 → 300000 |
| `test-parts-ocr-auto-runtime.mjs` | browser → serial | 300000 → 300000 |
| `test-parts-redraw-parallel-runtime.mjs` | browser → serial | 300000 → 300000 |
| `test-parts-selection-runtime.mjs` | browser → serial | 300000 → 300000 |
| `test-parts-undo-steps-runtime.mjs` | browser → serial | 300000 → 300000 |
| `test-poster-repair-seam.mjs` | browser → serial | 300000 → 300000 |
| `test-ux-h-ui.mjs` | browser → browser | 300000 → 600000 |
| `test-vector-palette-real-runtime.mjs` | browser → serial | 300000 → 300000 |
| `test-vector-structure-optimize-real.mjs` | browser → serial | 300000 → 300000 |
| `test-vector-structure-optimize-ui.mjs` | browser → serial | 300000 → 300000 |
| `test-vector-structured-gradient-real.mjs` | cpu → serial | 300000 → 300000 |
| `test-vector-structured-gradient.mjs` | cpu → serial | 300000 → 300000 |
| `test-vector-structured-joints.mjs` | cpu → cpu | 300000 → 600000 |
| `test-vector-structured-stage-cache-limit.mjs` | cpu → cpu | 300000 → 600000 |
| `test-integ-detached-launcher.mjs` | 新增 → cpu | 新增 → 300000 |
| `test-integ-timing-lanes.mjs` | 新增 → cpu | 新增 → 300000 |

显式补登记但分道不变：test-parts-assembly-cache-runtime.mjs、test-enhance-vector-precheck.mjs仍为serial。其他改变均来自上表的真实计时门，没有改动业务断言或给失败加跳过。

## 验证命令与退出码

| 命令 | 退出码 | 结果 / 证据 |
| --- | ---: | --- |
| node scripts/test-integ-timing-lanes.mjs | 0 | 完整33道门清单、全部自测通过；timing-lanes.log |
| node work/build-cache/ux-o/negative-timing-check.mjs | 1（预期） | 仅在内存移除font-match独占，报195/196行两道门及两种修复办法；timing-negative.log。未改坏仓库。 |
| node scripts/test-integ-detached-launcher.mjs | 0 | Codex独立6项假驱动验收；launcher-independent.log、launcher-independent/launcher-test-results.json |
| node scripts/run-p13-integ.mjs --dry-run --verbose（改前） | 0 | 只规划；dry-run-before.json |
| node scripts/run-p13-integ.mjs --dry-run --verbose（改后） | 0 | 只规划；dry-run-after.json |
| node work/build-cache/ux-o/finalize-evidence.mjs | 0 | 调度差异、门清单、已有策略/源码范围与证据一致性断言；dry-run-diff.json、scope-and-policy-check.json |
| `node scripts/test-p16-integ-runner.mjs` | 0 | checks/test-p16-integ-runner/test.log、result.json |
| `node scripts/test-p18-integ-outside.mjs` | 0 | checks/test-p18-integ-outside/test.log、result.json |
| `node scripts/test-integ-cache-persist.mjs` | 0 | checks/test-integ-cache-persist/test.log、result.json |
| `node scripts/test-integ-cache-storage.mjs` | 0 | checks/test-integ-cache-storage/test.log、result.json |
| `node scripts/test-integ-compiled-driver.mjs` | 0 | checks/test-integ-compiled-driver/test.log、result.json |
| `node scripts/test-p19-integ-cache-size.mjs` | 0 | checks/test-p19-integ-cache-size/test.log、result.json |
| `node scripts/test-integ-driver-fingerprint.mjs` | 0 | checks/test-integ-driver-fingerprint/test.log、result.json |
| `node scripts/test-p14-integ-runner.mjs` | 0 | checks/test-p14-integ-runner/test.log、result.json |
| `node scripts/test-p18-integ-deps.mjs` | 0 | checks/test-p18-integ-deps/test.log、result.json |
| git diff --check -- scripts/qa/p13-integ-policy.mjs scripts/qa/integ-inputs.mjs | 0 | 已跟踪改动无空白错误。 |
| npx tsc --noEmit | 0 | tsc.log；仅有继承npm store-dir环境配置的警告，无类型错误。此后仅调整QA脚本，src/与类型环境未变。 |

相关测试发现命令：rg -l "p13-integ-policy|integ-inputs" scripts -g "test-*.mjs"，退出0；清单related-policy-test-list.txt。包含原有fingerprint、p14、p18-deps与新守卫；p13-driver按下节约束未执行。相关9项检查在最终策略补登记后已全部重跑。

## 开发期问题、已修复与未执行项

- 已保留测试先行证据：timing-red.log、timing-policy-red.log、timing-edge-red.log均为预期退出1；补齐实现/策略后最终退出0。启动器测试初期捕获Windows目标文件原子替换短暂EPERM，已用有界重试修复；收尾锁过早释放竞态也已修复并独立复测。详情launcher-README.md，早期失败不冒充最终结果。
- 未执行test-p13-integ-driver.mjs：它嵌套规划/运行整套主仓驱动，按用户本次允许留给主仓执行。其余指定及搜索发现的现有测试均退出0；没有环境阻塞或基线业务失败。
- 未跑3小时整套回归、真实业务计时/夹具/GPU长测，也未真实关闭用户终端。独立启动由假驱动验证前台退出后后台继续、归档、锁及环境合同，不能代替真实长回归记录。
- 启动器隐藏--driver、--summary、--lock和MOMO_QA_DETACHED_LOCK只供自测，测试未触碰真实p13-integ/.detached.lock。异常遗留.reclaim标记保守拒绝启动，不自动递归删除。

## 独立启动器用法

```powershell
node scripts/qa/run-integ-detached.mjs work/build-cache/下一轮回归 --full
```

前台打印monitorPid、regression.log及launcher.json路径后退出；结束后输出目录保存独立summary.json。MOMO_QA_NODE_MODULES、QA端口和其他调用方环境均照常继承。这里只提供用法，没有启动真实回归。

## 清理状态

本轮缓存清理命令在执行前被策略拦截（`blocked by policy`），未提供更具体原因。按项目约束停止清理，未换工具或命令重试删除。因此 `checks/*/cache` 下的测试副本与编译缓存，以及本轮npm缓存（若存在）仍保留；日志、JSON验收结果均完整。记录见 `cleanup-blocked.json`。这不影响上文已完成的代码与验证结果。
