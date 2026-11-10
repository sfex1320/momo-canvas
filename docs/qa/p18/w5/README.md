# P18-W5 结构化矢量提速

交付实现已完成；总耗时目标未达标。最终三个夹具的 SVG、plan、parts、metrics 共 12 个原始 UTF-8 文件逐字节相同。没有降低分辨率、改阈值、换候选顺序或调整取舍逻辑。未提交、未推送，无外部 Agent、真实付费请求、Rust 修改或原生 MOMO 启停。

## 最终实测

每个夹具的基线/最终各启动一个独立 Chromium，按原尺寸新建会话，无阶段缓存命中；逐图顺序运行，无其它本任务测试同时执行。CPU 守门，同一 Chromium/OffscreenCanvas 后端。总时长包含会话整理，图片解码在计时前完成。完整设置与所有阶段原始毫秒数见 [summary.json](summary.json) 和 [phase-timings.json](phase-timings.json)。

| 夹具 | 原尺寸 | 基线秒 | 最终秒 | 减少 | 目标秒 | 达标 |
|---|---:|---:|---:|---:|---:|---|
| 画板 2 | 849×849 | 17.08 | 12.11 | 29.1% | 10.00 | 否 |
| 启航 | 3840×1584 | 36.56 | 31.46 | 14.0% | 25.59 | 否 |
| 3296×2512 卡通 | 3296×2512 | 52.91 | 44.82 | 15.3% | 37.03 | 否 |

| 夹具 / 版本 | 主色 | 部件 | 鞋带 | 层序 | 笔触 | 几何 | 补全 | 结构优化 | 输出 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 画板 2 / 基线 | 3.47 | 0.18 | 0.00 | 4.06 | 3.19 | 2.84 | 0.00 | 2.37 | 0.63 |
| 画板 2 / 最终 | 2.72 | 0.17 | 0.00 | 0.99 | 2.93 | 2.75 | 0.00 | 1.64 | 0.58 |
| 启航 / 基线 | 20.39 | 1.66 | 0.00 | 0.00 | 2.02 | 0.58 | 0.00 | 6.95 | 4.45 |
| 启航 / 最终 | 18.02 | 1.64 | 0.00 | 0.00 | 2.00 | 0.55 | 0.00 | 4.42 | 4.27 |
| 3296×2512 卡通 / 基线 | 19.02 | 2.26 | 0.00 | 0.00 | 5.23 | 7.13 | 0.00 | 13.12 | 5.37 |
| 3296×2512 卡通 / 最终 | 14.54 | 2.24 | 0.00 | 0.00 | 5.37 | 7.25 | 0.00 | 9.45 | 5.18 |

单位为秒。结构优化是输出后的独立阶段，不与输出阶段重复计时；输出内含首次回渲、像素指标及回源检查。总用时还包括缓存/快照大小校验、会话整理等开销。

| 夹具 / 版本 | 快照 | 重拟合 CPU | 简化 CPU | 邻接 | 近邻 | 原稿回渲 | 候选回渲 | 可见块/对象守门 | 像素指标 | 候选墙钟 | 优化并行 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| 画板 2 / 基线 | 0.14 | 1.14 | 0.17 | 0.11 | 0.04 | 0.01 | 0.01 | 0.10 | 0.29 | 未单拆 | 串行 |
| 画板 2 / 最终 | 0.13 | 1.73 | 0.25 | 0.06 | 0.04 | 0.00 | 0.00 | 0.10 | 0.14 | 0.89 | ×6 |
| 启航 / 基线 | 0.10 | 1.87 | 0.69 | 0.08 | 0.03 | 0.05 | 0.05 | 0.19 | 2.37 | 未单拆 | 串行 |
| 启航 / 最终 | 0.10 | 2.44 | 0.88 | 0.02 | 0.03 | 0.00 | 0.05 | 0.16 | 1.14 | 1.43 | ×5 |
| 3296×2512 卡通 / 基线 | 0.38 | 2.66 | 0.83 | 0.62 | 3.49 | 0.04 | 0.04 | 0.26 | 3.22 | 未单拆 | 串行 |
| 3296×2512 卡通 / 最终 | 0.38 | 3.70 | 1.04 | 0.31 | 3.49 | 0.00 | 0.04 | 0.27 | 1.58 | 1.77 | ×6 |

CPU 为各路径耗时之和，并行后可大于墙钟，不能相加当总耗时。最终还单独记录 pathGuard/core；基线未单拆的最后路径守门及核心检查计入优化总用时。吸收、连续场、初次 raster/core/pixelMetrics 等均保存在原始 JSON。优化比较原本按整图回渲并逐对象取样，并不是每个对象都整图回渲。

## 热点与差距

基线逐对象重拟合/简化确实串行，但不是所有样本的最大热点。画板 2 的层序 4.06→0.99 秒，结构优化 2.37→1.64 秒；剩余主色、笔触、几何约 8.41 秒，连同守门和输出仍超过 10 秒。启航最终主色约 18.02 秒，占总时长约 57%；卡通图主色 14.54 秒、几何 7.25 秒、笔触 5.37 秒，近邻分组仍约 3.49 秒。只优化末尾无法让总时长再减少到目标值，未为达标改变算法。

before-profiled.json 的 CPU 采样仅用于定位，不参与比值。after-first.json 保留了早期 16 路探索版卡通图一次 71.83 秒（其中几何 33.30 秒）的异常测量；最终交付池上限为 6 路，新浏览器复测几何 7.25 秒。没有宣称已经定位该次抖动的根因，也没有删掉这条数据。

## 实现

- 独立路径最多六路并行，预留两核、按批限流、按原索引合回；合并、逐对象/可见块守门、尝试与退回仍按原顺序执行。Worker 创建/发送/运行/解码/超时失败后，本次禁用并整批串行回退；完成释放池，取消保持 AbortError。
- 浏览器入口显式注入优化池，纯像素入口默认串行，保留 Node 后端和旧调用的行为。
- 本次运行复用优化前已有回渲、最终已验收回渲及原图侧边缘/距离场；不复用候选守门结论，不改阶段缓存 structuredClone 合同。
- 主色/骨架/边缘热循环减少临时数组与闭包；8位源 RGB→Lab 有界缓存，浮点输入保留原公式；层序略过不消费的背景连通块。
- 现有耗时行只加结构优化用时与实际线程/回退信息，无布局/CSS 修改。详细统计只在本次进度里传递，候选 schema、plan、parts、metrics 不加字段。K 仅本页当次可见，重启/旧候选保留原有 elapsedMs。

## 校验与退出码

| 检查 | 参数 | 退出码 |
|---|---|---:|
| build | — | 0 |
| run-p13-integ.mjs | --bundle-check | 0 |
| test-vector-optimize-visible-blocks.mjs | — | 0 |
| test-vector-structure-optimize-alpha-real.mjs | — | 0 |
| test-vector-structure-optimize-fallback-ui.mjs | — | 0 |
| test-vector-structure-optimize-fallback.mjs | — | 0 |
| test-vector-structure-optimize-off-baseline.mjs | — | 0 |
| test-vector-structure-optimize-real.mjs | — | 0 |
| test-vector-structure-optimize-ui.mjs | — | 0 |
| test-vector-structure-optimize.mjs | — | 0 |
| test-vector-structured-hotloops-parity.mjs | — | 0 |
| test-vector-structured-manual.mjs | — | 0 |
| test-vector-structured-optimize-timing-ui.mjs | — | 0 |
| test-vector-structured-parallel-chrome.mjs | — | 0 |
| test-vector-structured-parallel-fit.mjs | — | 0 |
| test-vector-structured-parallel-optimize.mjs | — | 0 |
| test-vector-structured-parity.mjs | — | 1 |
| test-vector-structured-refit.mjs | — | 0 |
| test-vector-structured-simplify.mjs | — | 0 |
| test-vector-structured-stage-cache-baseline.mjs | — | 0 |
| test-vector-structured-stage-cache-limit.mjs | — | 0 |
| test-vector-structured-stage-cache.mjs | — | 1 |
| test-vector-structured-stage-cache.mjs | --unit | 0 |
| test-vector-structured-unit.mjs | — | 0 |
| test-vector-vspeed-ui.mjs | — | 0 |
| tsc | — | 0 |
| 最终逐图基线 / 最终比较（6 次命令） | 新浏览器，每图各一次 | 0（全部） |
| git diff --check | — | 0 |

完整阶段缓存为 34 项：33 项完成逐字节比较、0 跳过；画板 2 · 六色被已有“part-shoelace-2-lace-7 无填充轮廓”门禁在冷热两条路径同时拒绝，退出 1，不能算通过。现有 p13-integ-policy.mjs 已登记该 case 和错误，未改断言/标准。阶段缓存单元、既有拒绝基线脚本均为 0。

完整 parity 退出 1：缺少本工作区的 docs/qa/svg-structure-20261103/semantic-baseline.json，仓内搜索也没有该夹具。未读取主仓、伪造基线或降低检查；由 Claude 在有该夹具的主仓补跑。

最终 bundle-check 退出 0：160 passed / 0 failed / 19 unsupported / 11 partial，详见 [预检报告](run-p13-integ-final/bundle-check/summary.json)。这是静态打包检查，不等于这些测试的业务断言通过。本任务只分配十个端口，因此保留 full 档覆盖，预检并行上限设为十路、浏览器六路，端口 1640–1649。初次端口配置错误和旧界面 Vite 冷启动/产物路径失败保留 previous 日志；正确配置后重跑为 0。

新增 Worker 检查覆盖乱序、池复用、输入不变、七类故障回退、禁用、取消、无 Worker、小任务；热循环对照含 35 组骨架、25 组主色/覆盖率及三种额外数值输入。复渲染测试先在基线失败（2 次而不是 1 次），再在实现后通过。另有 36 项核心、17 项优化、9 项异常回退、8 项可见块守门、45 组部件微调及正式打包 Worker 检查通过。

## 文件哈希

已重新读取实际生成文件，验证 SHA 与原始 Buffer 字节相同。列表另存 [hash-comparison-final.json](hash-comparison-final.json)。

| 文件 | 字节数（前=后） | 基线 SHA-256 | 最终 SHA-256 |
|---|---:|---|---|
| board-2.svg | 58165 | 82811a43fbbe3c07856acc8435d67630bdb1fd7d1d52ca400ab54f06689ab030 | 82811a43fbbe3c07856acc8435d67630bdb1fd7d1d52ca400ab54f06689ab030 |
| board-2.plan.json | 442605 | 5d8c1fd4cc929798951f4db40a698d7948daa6db89a82a10dea5ced9ff4ef78d | 5d8c1fd4cc929798951f4db40a698d7948daa6db89a82a10dea5ced9ff4ef78d |
| board-2.parts.json | 58913 | 830c6e560228edd426c94a78e07975255ec4a76f364f27a766778a3b9b7ed1ed | 830c6e560228edd426c94a78e07975255ec4a76f364f27a766778a3b9b7ed1ed |
| board-2.metrics.json | 4288 | 96c8f9c9582bb647e01789d08b1214049fbd9aaf160cba4e6683519f5904dbfc | 96c8f9c9582bb647e01789d08b1214049fbd9aaf160cba4e6683519f5904dbfc |
| qihang.svg | 12673 | 64667b81bff9826eadf3e4f735f745efbc5a0a44e2070e4e4125d01c6ea39fde | 64667b81bff9826eadf3e4f735f745efbc5a0a44e2070e4e4125d01c6ea39fde |
| qihang.plan.json | 79830 | df28d14d87d63c03ebc448c8e39cf4b2a2aa3267e4f501d4b4a82aee179e96d4 | df28d14d87d63c03ebc448c8e39cf4b2a2aa3267e4f501d4b4a82aee179e96d4 |
| qihang.parts.json | 10171 | 24a24def82cf516b6e42e156519f8381b19867feed2194942d98f33bd85a8da3 | 24a24def82cf516b6e42e156519f8381b19867feed2194942d98f33bd85a8da3 |
| qihang.metrics.json | 1820 | 0fe1bed643713ecc41cbe1b8c9feba1a15a4010523c4bc9b1b98add0dc0fae3a | 0fe1bed643713ecc41cbe1b8c9feba1a15a4010523c4bc9b1b98add0dc0fae3a |
| cartoon.svg | 44914 | 316adef5708eadecf1efd5b0fe1f55af0a80f0cfe3bacca7e67d130f7cc800b4 | 316adef5708eadecf1efd5b0fe1f55af0a80f0cfe3bacca7e67d130f7cc800b4 |
| cartoon.plan.json | 287270 | b7a24bbc66387219179356c08f46abf444242413199bc6572fef0869072f5424 | b7a24bbc66387219179356c08f46abf444242413199bc6572fef0869072f5424 |
| cartoon.parts.json | 41203 | b9bad9236b8aab6fe5a4541578d838685f496ee9670cda6ff9154bad1512efe8 | b9bad9236b8aab6fe5a4541578d838685f496ee9670cda6ff9154bad1512efe8 |
| cartoon.metrics.json | 3902 | edeffe63e20ddcba1b5497a43c985f3e80ae7f0f36cf8fd5066d590fae50e8d6 | edeffe63e20ddcba1b5497a43c985f3e80ae7f0f36cf8fd5066d590fae50e8d6 |

## 界面证据

已查看截图；沿用既有文字样式，未横向溢出。新生成结果显示实际“并行 ×2”，候选回开保持同一报告。

[云白](test-vector-structured-optimize-timing-ui/timing-light.png) · [深空蓝](test-vector-structured-optimize-timing-ui/timing-dark.png) · [深邃黑](test-vector-structured-optimize-timing-ui/timing-black.png) · [600px 窄窗口](test-vector-structured-optimize-timing-ui/timing-narrow.png)

## 改动文件

- docs/使用说明/MOMO智能矢量化-使用说明.md
- scripts/bench-vector-structured-optimize-speed.mjs
- scripts/test-vector-structured-hotloops-parity.mjs
- scripts/test-vector-structured-optimize-timing-ui.mjs
- scripts/test-vector-structured-parallel-optimize.mjs
- scripts/vector-structured-w5-runner.mjs
- src/core/vectorRebuild/structured/README.md
- src/core/vectorRebuild/structured/client.ts
- src/core/vectorRebuild/structured/fallback.ts
- src/core/vectorRebuild/structured/metrics.ts
- src/core/vectorRebuild/structured/optimizationTiming.ts
- src/core/vectorRebuild/structured/optimize.ts
- src/core/vectorRebuild/structured/optimizePathWorker.ts
- src/core/vectorRebuild/structured/parallelOptimize.ts
- src/core/vectorRebuild/structured/pipeline.ts
- src/core/vectorRebuild/structured/raster.ts
- src/core/vectorRebuild/structured/refit.ts
- src/core/vectorRebuild/structured/structuredWorker.ts
- src/core/vectorRebuild/structured/types.ts
- src/modules/canvas/VectorRebuildPanel.tsx
- docs/qa/p18/w5/：本报告、汇总、阶段数据、逐文件哈希、测试退出码/日志与截图。

运行辅助器和手动基准故意不以 test- 命名，避免主仓自动回归把需要参数的运行器或需要先建立基线的手动基准当作普通叶子测试。可复现命令为 node scripts/vector-structured-w5-runner.mjs bench-vector-structured-optimize-speed.mjs --baseline --fixture=board-2 --tag=final-before-board-2，以及移除 --baseline、改 tag=final-after-board-2；其它两图对应 qihang / cartoon。所有构建、浏览器资料、缓存与临时文件均在 work/build-cache/p18-w5。

## 仍需主仓复核

补齐 semantic-baseline.json 后的完整 parity、真实 GPU test-vector-gpu-real、主仓整套回归及原生交互。未运行真实 OCR/Python、ComfyUI、付费模型或 Illustrator/Photoshop。保留本轮最近一次 G 盘缓存供整合复核（尚未合并）；未清理夹具、共享依赖或其它轮次文件，本轮释放 0 字节。
