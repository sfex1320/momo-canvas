# P13-W5 卡死与结束状态

当前状态：允许范围内的读取、候选、文字缓存、完成写回和终态修复已完成；本任务没有全通过。真实性能测试仍在矢量面板色板计算处失败，旧组装交互 P95 断言也失败，未放宽阈值。未收到追加控件文件范围的答复，未修改该控件。

本轮由 Codex 本人实施，不调用其他 Agent；不启动 MOMO，不发付费模型请求，不读写用户 AppData，不提交、不推送。初始源码仍等于 2f6083e，上一轮只有三个新脚本与未完成证据。本次重新取得基线后才修改源码。指定暂存命令因 worktree 索引在工作区外而被沙箱拒绝，改用只读 diff；未绕过索引权限。

## 根因与改法

真实画布只有四个节点，但拆件宿主候选很大。重复调用 asVectorRebuildDraft 会逐候选重复 validateStructured、JSON 编码和 structuredSvg；虚拟拆件宿主、组装指纹与订阅读口叠加，使一次操作重复规范化数百次。该结论与题目静态线索一致。另一个独立实测根因是 VectorStructuredControls.tsx 的 useMergePalette：主线程 prepareColorPalette 单次约 20–25 秒，之后 removeNoise 约 0.3 秒。这个瓶颈不在原允许文件范围内，仍未修复。

- draft.ts：按候选对象身份和完整源上下文（hash/宽高/revision）WeakMap 缓存；草稿也按身份缓存。新对象继续经过原完整校验，不改 5MiB 合同、未知字段、源绑定或坏稿拒绝规则。
- store.ts：写口规范化并裁剪候选；参数规范序列化与 SVG 哈希共同索引，哈希命中后仍比较 SVG 正文。相同结果选回已有候选；保留最近三个加当前选中。历史数组和撤销节点不做原地修改。
- partsVector.ts：SVG 审计 LRU，最多 32 项、16M 字符（含键和审计后的正文）。
- partsText.ts / partsAssembly.ts：文字 PNG 仅在 32M 字符、128 项内存 LRU；非枚举 rendered 读口兼容现有读取，不进入 JSON 或对象展开。组装缓存只保存该内存读口；缺失时重新渲染，仍复用几何、像素和预览缓存。
- blobStore.ts：保存、加载和分享包处理均剥离旧 textConversion.rendered；不修改原记录或撤销快照，其他外置协议不变。
- runner.ts / structuredRender.ts / structured/client.ts：结构整理、SVG、createReplay 和 PNG 在独立收尾 Worker 完成；主线程边界之间让出任务，持续报告“保存结果…”。写盘后只核验一次，原图和同源宿主共用探针；仍校验真实字节、尺寸、版本及 CAS。收尾线程交付、失败或取消即终止；重复/未挂接结果同时释放新拟合会话和新预览文件。
- VectorRebuildPanel.tsx：保存补丁排空后补核权威终态；action finally 再核对一次。保留 board/node/draft 身份、operationRevision 和待存补丁守卫。

## 三轮真实数据

baseline-completion.json 是上轮中断前的旧线索，未用于本轮结论。baseline.json 为本次修改源码前完整三轮，after.json 为相同夹具和阈值的完整三轮。首次基线自动化的 30 秒等待被阻塞拖超时；保留原失败在 G 盘缓存 baseline-timeout.json，仅把操作等待改为 120 秒，性能目标未变。续跑后的候选切换明确选另一项，增加零像素 Worker 断言。

单位 ms；均为 PerformanceObserver longtask 最长时长。0 表示该步骤未记录到至少 50ms 的长任务，不表示操作耗时为零。

| 步骤 | 基线 1 / 2 / 3 | 修改后 1 / 2 / 3 | 目标 |
|---|---:|---:|---:|
| 打开拆件 | 0 / 2302 / 2899 | 0 / 66 / 0 | ≤200 |
| ③ | 0 / 0 / 0 | 0 / 0 / 0 | ≤200 |
| ④首次 | 4609 / 22032 / 27571 | 257 / 59 / 85 | ≤500 |
| ④→③→④ | 13268 / 21364 / 25298 | 64 / 59 / 81 | ≤500 |
| 打开矢量面板 | 20705 / 1302 / 1381 | 21455 / 110 / 162 | ≤200，失败 |
| 切换候选 | 20447 / 1252 / 22716 | 20224 / 25077 / 150 | ≤200，失败 |
| 关闭 | 0 / 0 / 0 | 0 / 0 / 121 | ≤200 |
| 真实大小候选完成写回 | 1585 / 2104 / 2648 | 104 / 105 / 132 | ≤300 |
| 15MB 保存 | 78 / 80 / 72 | 58 / 77 / 72 | >100 再改 |

④首次 normalizeVectorCandidate 次数由 108/336/400 降到 6/0/0；④往返由 216/288/360 降到 0/0/0。④往返三轮像素 Worker 调用均为 0。完整测量保存每步总阻塞、计时、调用数和 JS 堆，见两个 JSON；嵌套函数计时不能相加。完整 after 三次 GC 后主线程堆为 26.9/27.2/29.1MB，比首轮增加约 2.2MB；独立完成写回复测为 277/119/113ms，堆 24.3/23.8/25.6MB，见 after-completion.json。Worker 堆不包含在这些主线程堆数值中，会话另外验证计数和释放。

真实夹具、原尺寸图片及引用均从本工作区按字节提供，模型和桌面 IPC 使用隔离桩；字体表不可用时走产品的原位图兜底，因此这份基线不验证本机字体质量。完成写回使用夹具中真实大小候选；完整 runner 用 64×48 确定性图验证流程、字节、守卫与释放，不把它冒称为真实 4K 完整生成耗时。无外网请求、无原生 GUI 验收。

## F 项取舍

候选正文暂不另做文件外置：去重、限量和身份缓存后，组装及完成写回已达到目标；剩余 20–25 秒阻塞来自色板算法。追加文件协议不会解决该阻塞，故不扩大持久化与撤销兼容范围。

15MB 保存三轮最长单次阻塞始终小于 100ms，保留现有保存队列、严格 flush 与滚动备份。首次主文件加到期备份会出现两个长任务，总阻塞基线 152ms、修改后 113ms，单次最长 78/58ms；这里没有把总阻塞隐藏成一次。未改 boardStore.ts 或 persist.ts。

拟合 Worker 和检查点仍各至多两个；真实收尾测试连续三次为 1/1、2/2、2/2，显式释放后均为 0。收尾 Worker 的成功、异常和取消均回收到 0。真实 runner 第二次相同结果不追加候选，新会话被释放，仍仅 1/1；源同 URL 改字节失败也不保留新会话。检查点恢复语义保留。

## 验收与剩余项

命令、全部尝试的退出码和 G 盘日志在 test-results.json；最终结果看同名测试最后一次记录。性能脚本没有下调任何阈值，旧断言也未放宽。

退出 0：test-parts-panel-perf-runtime.mjs、test-parts-text-vector-runtime.mjs（49项）、test-parts-text-sheet-runtime.mjs、test-vector-parts-ui.mjs、test-vector-parts-status.mjs、test-vector-structured-gradient.mjs（20项，含 gradient:off + layering:cutout 逐字节兼容）、test-parts-export.mjs（34组）、test-vector-terminal-state-runtime.mjs、test-vector-draft-perf.mjs、test-vector-completion-runtime.mjs、test-vector-runner-completion-runtime.mjs、test-parts-rendered-cache-runtime.mjs、test-board-save-snapshot.mjs、test-blob-lru.mjs。tsc --noEmit 和 npm run build -- --configLoader runner --outDir work/build-cache/p13-perf/dist 均退出 0；构建有既有大块提示。

未通过：

1. test-parts-perf-real-runtime.mjs 退出 1：矢量面板同步色板阻塞 20–25 秒；源码在 VectorStructuredControls.tsx，不在允许列表内。其余操作阈值和三轮堆条件均满足，但本脚本整体不得记通过。
2. test-parts-assembly-cache-runtime.mjs 退出 1：P95 ≤16ms 断言，首次 21.0ms、复测 19.9ms。使用 harness 自带 baseline:true 加载 HEAD（即 2f6083e）组装核心和原面板调用路径对照，基线 22.7ms，同样失败。前13项通过；该断言之后的检查未执行。没有为得到0而跳过断言或改变浏览器时钟。
3. 额外 test-vector-rebuild-core.mjs 退出 1：旧测试的执行边界桩缺少 toDataUrl、shrinkForVision、useUi、parseJsonLoose 四个导出。用 git show 2f6083e 的全部 src 模块做加载对照，仍是相同四个构建错误；记录为既有测试桩不兼容，不改断言或扩展产品范围。关键源守卫另由真实 runner 测试独立覆盖。

terminal-state.json 覆盖拆件/普通宿主各连续两次、关闭重开、保存期间终态通知被挡住、action finally 错过订阅通知后的复核；权威草稿、面板与运行任务均终止。截图为该隔离终态场景，暂不加载色板计算。runner-completion.json 还覆盖去重、真实 apply、裁剪后 history 保全及撤销/重做、同 URL 源字节变化拒绝。

## 改动文件

产品：src/core/vectorRebuild/{draft.ts,store.ts,runner.ts,structuredRender.ts,structured/client.ts}；src/core/{partsVector.ts,partsAssembly.ts,partsText.ts,blobStore.ts}；src/modules/canvas/VectorRebuildPanel.tsx。

新增脚本：test-parts-perf-real-runtime.mjs、test-vector-terminal-state-runtime.mjs、test-vector-draft-perf.mjs、test-vector-completion-runtime.mjs、test-vector-runner-completion-runtime.mjs、test-parts-rendered-cache-runtime.mjs、test-p13-perf-suite.mjs。已有测试只补端口/输出目录环境变量支持：test-parts-panel-perf-runtime.mjs、test-vector-rebuild-core.mjs、p10d1-save-harness.mjs。测试生成的旧证据目录文件已移回缓存或还原为本轮前内容，正式证据只在本目录。