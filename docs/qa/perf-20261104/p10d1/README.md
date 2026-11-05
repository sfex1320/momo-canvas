# P10d1：画布保存、外置缓存与 Agent 账本只读分析

保存与缓存改动、专项验收已完成。**完整历史回归没有达到“全部退出 0”：17 项通过、61 项失败、2 项因原生操作约束阻塞。61 项在替换为改前保存源码后也失败，不能标成通过。** 本轮不改 Agent 生产代码、不提交、不推送。

## 改动范围与保存语义

- `src/core/blobStore.ts`：同步复制容器，已知且落盘的大字符串直接换引用；未知内容留下回填槽，随后异步 SHA-256/写盘。完成后释放待办原文与 setter。`WeakMap` 按不可变画布对象复用外置树，活动与归档画布均可复用；对象变化重新捕获；跨保存只缓存成功结果，失败不会连带拒绝已排队的 strict 快照。
- `src/core/stores/boardStore.ts`：只改 `saveBoardSnapshot`。移除全量 `structuredClone`，当刻捕获快照，状态发布和 `saveSeq` 更新仍在原位置；媒体处理等待前一笔保存完成，过期普通快照不写 blob，strict 始终写自己的调用时快照。主文件、保护模式、10 分钟滚动备份、flush 和退出保存入口保持原路径。
- 两缓存共用 `BLOB_CACHE_CHAR_BUDGET = 256 * 1024 * 1024` 字符预算，按各索引所持原文长度保守计费，同文双索引计两份。命中更新 LRU；单条超预算不留存。`written` 仍只留 hash，淘汰后重新哈希但不重复写文件；并发同 hash 写入合并。hydrate、分享包与磁盘 GC 有回归覆盖。
- 现有脚本仅改 `scripts/qa/canvas-hotkeys.mjs` 的端口读取：`MOMO_QA_PORT`，缺省仍 1430。`test-parts-perf-runtime.mjs` 原已支持此变量，无需修改。
- 新增 `test-board-save-snapshot.mjs`、`test-blob-lru.mjs`、`test-board-save-perf.mjs`；共用 `p10d1-save-harness.mjs`、保留旧实现的 `p10d1-save-legacy.mjs`；另新增批跑与只读分析脚本。没有新增依赖、Rust/Python 或 P10d2 组件改动。既有 P10a 工作区修改保留。

## 保存性能

同一 Chromium，活动画布 3 张各 8Mi 字符 dataURL + 50 普通节点；10 个非活动画布各 2 张 4Mi 字符 dataURL。每次修改一个普通节点的位置后保存；700ms 防抖等待不计入算法耗时。旧算法完整保存在测试夹具中，改前输入与任务开始时源码一致。

| 指标 | 改前 | 改后 |
| --- | ---: | ---: |
| 冷保存同步阻塞 | 75.0ms | 0.8ms |
| 热保存同步阻塞 | 72.9ms | 0.2ms |
| 连续 20 次同步阻塞范围 | 59.1–133.2ms | 0–0.5ms |
| 连续 20 次改动 + 保存总耗时 | 1923.8ms | 4.2ms |
| 冷保存峰值额外内存（近似） | 140.87MiB | 104.16MiB |
| 热保存峰值额外内存（近似） | 104.43MiB | 0.13MiB |
| 连续 20 次峰值额外内存（近似） | 356.57MiB | 0.99MiB |
| 连续 20 次读取非活动画布节点 | 200 次 | 0 次 |

首次捕获仍读取 10 个非活动画布；后续同对象不再深走。同步阻塞满足 ≤50ms。0ms 表示计时器分辨率下不可分辨，不代表零 CPU。

内存取 CDP `Runtime.getHeapUsage` 的 `usedSize + backingStorageSize`（5ms 异步采样）及主线程 `performance.memory.usedJSHeapSize`（调用后/完成后采样）两者观测到的较大增量，基线均先 GC。同步/微任务期间 CDP 采样可能被延后，故同时记录主线程采样。此为近似观测峰值，不是进程 RSS 上界。文件边界隔离，只保留文件名；JSON 在保存适配器边界真实序列化，不含 Tauri IPC/Rust/磁盘成本，也未启动原生应用。原始数据见 [改前](save-perf-before.json)、[改后](save-perf-after.json)。

## LRU 与快照验证

- 快照脚本 **11/11，退出 0**：多画布/归档的 `{v1: out}` 保存 JSON 逐字节等于旧实现；同步隔离；对象复用；strict/非 strict 交错；保存中途状态变化；状态发布时间；备份节流；保护/失败恢复；浏览器保持 dataURL；过期稿不写 blob；无未处理拒绝；非活动画布失败后，已排队 strict 仍能重试。同步订阅者重入 strict 的写盘顺序也逐字节匹配旧算法。补验红灯见 `snapshot-queued-failure-red.log`、`snapshot-reentrant-red.log`。旧实现对同步隔离与复用的失败证据为 `snapshot-red.json`。
- LRU 脚本 **4/4，退出 0**：共享预算与最近使用；分享包 hash 不冒充已落盘；hydrate/GC；超预算条目；200 张压力循环及淘汰后同引用、零重复写文件。Node 以 `--expose-gc` 运行，200 张各 2MiB 不同 dataURL 逐张加入并删除画布引用。隔离文件系统只保留路径，不让模拟磁盘成为 JS 内容根。
- 旧缓存回收后堆随图片数增长；新缓存约第 80 张后进入约 134MiB 平台。第 140→200 张：旧增长约 120MiB，新增长约 13KiB。首张再次保存：旧无需重算，新重新 SHA-256，引用一致，均不重复写文件。准确样本见 `blob-lru-before.json`、`blob-lru-after.json`；改前脚本为预期红灯，不能作为“退出 0”验收。

## 构建与历史回归门禁

| 命令/范围 | 结果 |
| --- | --- |
| `node node_modules/typescript/bin/tsc --noEmit -p tsconfig.json` | 退出 0 |
| `npm run build` | 失败：Vite 默认向只读依赖 junction 的 `.vite-temp` 写配置中间文件，EPERM |
| `npm run build -- --configLoader runner` | 退出 0，输出 `dist/` 在本 worktree；保留既有 bundle 大小警告 |
| 3 个新增专项脚本（默认 after） | 均退出 0 |
| `test-parts-fingerprint.mjs`、`test-parts-perf-runtime.mjs`、`qa/canvas-hotkeys.mjs`、`test-node-feedback-ui.mjs` | 均退出 0 |
| 关键词发现的可执行脚本 + 全部 `test-board-*.mjs` + 指定补充项 | 共 80 项：17 PASS / 61 FAIL / 2 BLOCKED |

全部脚本、退出码、耗时与逐脚本日志见 [regressions.json](regressions.json)。发现的 `run-task-coverage.json`、`qa/vector-merge.tsx` 是清单/页面支撑文件，不是独立 Node 入口。新增专项脚本单独执行，不在历史 80 项中重复计数。

历史批跑只在内存中适配测试的主仓硬编码路径为本 worktree，产物重定位至本轮缓存，临时 HTTP 服务使用 `MOMO_QA_PORT=1431`；不改旧测试逻辑或 Agent 源码。原生两个脚本需要真实 WebView/旧实机环境，与本轮约束冲突，未连接或运行。

61 个失败项用任务开始时的 `blobStore.ts`/`boardStore.ts` 替换输入后，仍全部退出非 0，见 [regressions-before.json](regressions-before.json) 与 `logs-before/`。典型原因：旧 esbuild 夹具没有 Markdown `?raw` loader；旧隔离依赖缺导出/未绑定新保护函数；历史实机 `initial-read.json`、旧验收图片/模块等缺失。`test-board-empty-video-slot.mjs` 缺历史实机夹具；`test-board-passive-measurement-persistence.mjs` 和 `test-board-explicit-revision.mjs` 通过。最终批跑使用独立缓存目录，输入源码摘要与当前文件一致，见 `verification.json`；没有把同名缓存冲突当成最终失败原因。本轮没有修改这些非端口测试来消除失败，因此**完整回归门禁仍未通过**。

## agent-runtime.json：仅分析副本

源文件只经复制读取，分析对象为 `work/build-cache/p10d1/real/agent-runtime.json`；没有执行 Agent Runtime 更新方法或修改 AppData。副本 SHA-256、逐次数据见 [agent-runtime-analysis.json](agent-runtime-analysis.json)，不输出请求/响应正文。

- 文件 20,863,411 字节，紧凑 JSON 16,609,234 字节；124 条：paused 77、needs_review 22、succeeded 15、failed 7、waiting_approval 2、canceled 1。
- 101 条 supervisor 回执，列表合计约 6.99MB；最大单个运行的 `receipts` 列表 1,305,599 字节，最大单条回执 93,225 字节。大头是 `request`（合计 6,844,008 字节），`responseText` 合计 121,641 字节。因此“约 1MB”主要是某运行累积的回执列表，不是单条回执。
- `store.ts` 每次 `changeAgentRuns` 成功更新都通过串行链先写整份 previous 备份，再写整份 next 主文件，随后公开状态；没有防抖/合并/无变化跳过。即 N 次成功更新对应 2N 次 `saveJSON`。8 个文件中 65 处调用/定义匹配行不是运行频率。静态副本无法还原真实每秒写盘次数，本轮未监视运行中的应用，不虚报写入 Hz。
- 本机 Node 对副本序列化 10 次：单次 56.2–63.2ms，额外 JS 堆约 25.91MB；两份同时序列化近似一次提交：126.5ms、额外堆约 51.83MB。未计 `changeAgentRuns` 的隔离克隆、排序/校验、IPC/Rust 与磁盘；这些数字不是原生完整写盘耗时。

建议留给 Agent 工作线另行设计：

1. 优先把大 `request`/响应正文按摘要外置到不可变回执文件；索引保留 id、状态、时间、模型、轮次、成本、摘要与完整性校验。恢复/校验前需能读取原正文，离线/缺文件必须明确失败。不要直接截断当前账本里的受保护字段。
2. 可以先评估归档 23 条 succeeded/failed/canceled 运行，原记录紧凑体积合计约 4.25MB。归档前核查未完成事务、跨运行引用、回滚父链与恢复依赖，保留可寻址索引及只读原文；不能只按顶层 status 直接删除。paused/needs_review/waiting_approval 101 条不应自动按“历史”清掉。
3. 合并仅用于非事务性的显示/进度更新；`prepared → board_saved → committed` 等持久边界继续逐步确认。无变化跳过也要保留显式 flush/检查点的真实落盘承诺。备份策略变化须验证故障恢复与写后状态公开顺序。

## 环境与路径偏差

指定 `G:/Project/momo-wt/tmp/p10d1/` 的子目录写入被沙箱拒绝；没有通过其他工具重试该受限目标。改用允许写入且位于 worktree 的 `work/build-cache/p10d1/`，所有本轮编译/测试进程的 TEMP/TMP/TMPDIR 指向此目录，npm cache 亦在其中。依赖 junction 只读，未安装/更新/删除依赖；没有读取主仓项目源码、启动/重启/强杀 MOMO、调用真实模型、写 AppData 或修改 AGENTS.md。

本证据目录仅含 README、结果 JSON 和日志；副本、页面、截图、编译中间文件在 G 盘缓存。构建仅验证前端，不宣称原生 GUI/真实磁盘端到端验收。