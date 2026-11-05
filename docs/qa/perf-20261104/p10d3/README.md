# P10d3：FlowEdge 拖动开销

最终四种场景 P95 均小于 16ms；120 帧内每条边剪刀落点零计算，松手后各计算 1 次。类型检查、构建与全部 9 组回归均已退出 0；最终源码哈希与性能测量一致。

## 前后对比

同一 worktree 的实际改前源码为基线，不使用 Git HEAD 中尚未包含 P10a/P10b/P10d1/P10d2 的旧源码。原夹具保持 60 节点、32 条边、120 帧、1500×950 视口及开发模式，端口固定 1435。耗时口径保留原脚本 flushSync(onNodesChange) 加强制布局读取；RAF 间隔与每帧样本也保存在 JSON。

| 助手 | 拖动对象 | 中位数 ms（前 → 后） | P95 ms（前 → 后） | 单边剪刀计算（含松手） |
|---|---|---|---|---|
| 关 | 普通 prompt-7 | 27.30 → 7.35 | 48.90 → 9.60 | 121 → 1 |
| 关 | 组成员 image-1 | 30.60 → 10.25 | 54.10 → 13.30 | 121 → 1 |
| 开 | 普通 prompt-7 | 29.40 → 7.30 | 49.80 → 10.90 | 121 → 1 |
| 开 | 组成员 image-1 | 30.25 → 9.55 | 51.80 → 12.50 | 121 → 1 |

普通节点拖动时，每条 FlowEdge 渲染 121 → 2 次；组成员拖动时，不相连边为 121 → 2 次，4 条相连边保持 121 次以实时更新路径。NodeWrapper 总执行 7381 → 121；EdgeWrapper 普通节点 3872 → 0、组成员 3872 → 480。NodePreview 位置变化渲染降为 0。

## 修改与审查

- FlowEdge：拖动时 React Flow 节点选择器返回稳定的 null，隐藏剪刀并跳过障碍构建/几何计算；松手订阅最新节点，useMemo 复用悬停状态变化时的几何结果。路径计算始终读取最新端点 props，未修改剪刀几何、CSS 延迟、删除或撤销实现。
- SmartCanvas：只在选中 ID 集合或边变化时重建显示边；固定节点点击/起拖、视口回调与按键/平移配置引用。保持原函数体和交互条件，未修改 React Flow 内部代码。单独 FlowEdge 优化后 P95 仍为 25.4–27.5ms，CPU 采样与 7381/3872 次包装器计数支持继续做这些局部改动。
- NodeShell：NodePreview 使用类型/data 的精确浅比较订阅，并 memo 化；点击仍读取当前媒体与实时上游。真实换图预览检查通过。
- 性能脚本：新增逐边渲染/剪刀计算、实际源码 SHA256、可选 CPU 采样；before 通过保存的工作树文件加载，不再替换为旧 HEAD。保留原目标与订阅断言，增加每实例剪刀计算 ≤ 2 的断言。

实际改动见 changes.patch 与 source-review.json。没有改动 AGENTS.md、Rust、Python、依赖或 React Flow 内部实现，没有委派、提交、推送、真实模型调用、AppData 写入或原生 MOMO 操作。

## 执行计划与回归

- [x] 保存实际改前源码并完成四场景基线；cut-count-red.log 证明新增剪刀计数回归在改前按 121 > 2 失败。
- [x] 完成最小优化、逐阶段采样和代码差异审查；不采用抽样重跑来覆盖未达标值，所有阶段结果保留。
- [x] 最终源码类型检查、生产构建、全部指定脚本及真实交互回归。
- [x] 所有指定旧脚本退出 0，无需改前源码失败对照；最终测试结论已记录。

## 证据与复现

- drag-before.json / drag-after.json：主要对照，夹具 sourceHash 一致；各记录 FlowEdge/SmartCanvas/NodeShell 的实际源码哈希。
- drag-flowedge-only.json、drag-smartcanvas.json、drag-preview.json：各阶段，包括尚未达标的 16.1ms，不覆盖旧结果。
- profile-true-*.cpuprofile 与 profile-summary.json：仅 FlowEdge 优化后的剩余热点诊断，独立于最终无采样性能结果。
- edge-runtime-after.json / .png：真实 SmartCanvas 的端点逐帧贴框、悬停延迟、遮挡、剪断/Ctrl+Z、选中样式、组内隐式依赖与媒体换图。

所有 TEMP/TMP/TMPDIR、QA 缓存和构建产物均在本工作树 work/build-cache/p10d3，依赖只读。设置 MOMO_QA_NODE_MODULES 与 MOMO_QA_PYTHON 为任务提供值，MOMO_QA_PORT=1435。运行 node scripts/test-canvas-drag-perf-runtime.mjs；改前另设 MOMO_QA_PHASE=before、MOMO_QA_BASELINE_DIR=本工作树/work/build-cache/p10d3/before-source。旧脚本批量运行入口为 node scripts/test-p10d3-regressions.mjs，仅适配证据/缓存落点与 Vite configLoader: runner，不改旧断言。

## 最终测试结果

| 检查 | 结果 |
|---|---|
| node node_modules/typescript/bin/tsc --noEmit -p tsconfig.json | exit 0 |
| npm run build -- --configLoader runner --outDir work/build-cache/p10d3/dist | exit 0 |
| test-canvas-drag-perf-runtime.mjs：改前 / 改后 | exit 0 / 0；最终 4 场景严格满足 P95 ≤ 16ms、剪刀计算 ≤ 2 |
| scripts/test-flow-edge-drag-runtime.mjs | exit 0 |
| scripts/test-board-selectors.mjs | exit 0 |
| scripts/qa/edge-cut-placement.mjs | exit 0 |
| scripts/qa/edge-cut-multiple.mjs | exit 0 |
| scripts/qa/canvas-hotkeys.mjs | exit 0 |
| scripts/qa/group-interactions.mjs after --verify | exit 0 |
| scripts/test-node-feedback-ui.mjs | exit 0 |
| scripts/test-hotkeys.mjs | exit 0 |
| scripts/test-parts-perf-runtime.mjs | exit 0 |

真实连线专项 36 项、全画布快捷键 206 项、分组 46 项、节点反馈 36 项通过。board selectors 与剪刀随机遮挡几何日志独立保存。拆件回归中位数 0.20ms，回收后堆增量 82592 字节，原持久化、无崩溃与实时失效断言全部通过。

rg 检索命中的 edge-cut-multiple.html/.tsx 由对应 .mjs 实际加载；性能脚本、几何脚本、两个新增测试入口均已执行。旧脚本仅在临时副本适配硬编码证据/缓存路径及 Vite runner，不改断言。所有旧回归均通过，没有用限时或跳过充当通过。测试夹具编写阶段的 edge-runtime-initial 诊断保留，最终判据见 edge-runtime-after.json。

verification.json 保存最终门禁、分支/HEAD、文件清单和与实测一致的源码 SHA256；regressions-after.json 保存逐脚本退出码、时间与原脚本哈希。剩余开销仍含相连边更新、当前普通组和 React Flow 受控更新，但本轮四种指定场景均已达到目标，不继续扩大优化范围。未做原生应用或真实模型验收。
