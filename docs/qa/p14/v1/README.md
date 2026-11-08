# P14-V1 结构化矢量分阶段缓存

已接入分阶段缓存和同图常驻 Worker。五图矩阵 32/34 通过，2 项既有算法拒绝；parity 因缺历史基线未通过，完整验收未全通过。

任务由 Codex 本人实施；不调用外部服务、不请求真实模型、不提交或推送。基线 `eccc189`；本地 `.cargo/config.toml` 保持原样，不属于任务改动。工作区没有单独的 `p14-common.md`，采用任务说明附带的通用约定；未发现适用于本路径的 `CLAUDE.md`。

## 计划与依赖核对

- [x] 为重复重建、阶段失效、数据隔离和会话恢复建立回归。
- [x] `stageCache.ts` 管理深拷贝、阶段键、耗时和有界淘汰；仅拆分 `pipeline.ts`，保持计算顺序和算法。
- [x] `client.ts` / `structuredWorker.ts` 按原图复用 Worker；取消仍终止对应 Worker；并行拟合子 Worker 的算法和管理保持原样。
- [x] `runner.ts` 按原图与识别配置复用解码和检测；接入显式重新识别及进度文案。
- [x] 执行五张真实图的缓存/冷启动等价、会话恢复、内存和耗时测试，及指定旧回归、tsc、build；逐条记录通过、拒绝与缺件。

主色实际读取 `colorCount`、`gradient`、`layering`（自动补色也依赖叠放）和颜色校对。部件/鞋带/层序读取主色、检测掩码、归属线/鞋带校对与渐变/叠放。笔触读取层序和叠放。几何读取笔触和容差。补全及输出/优化读取上述状态、容差、完整选项和完整校对；完整选项用于最终计划，不能因前置阶段命中而丢掉来源/设备等元数据。未知校对放进主色键，当前校验不支持的类型仍拒绝。

缓存入口和出口均使用 `structuredClone`，不把缓存对象直接交给算法；主色存去噪后的 `purified` 和去噪前的 `sourceLabels`；部件状态在归属线与层序完成后存储；几何在补全前存储；优化回写只影响本次会话的 sources。测试对实际缓存条目计算哈希，检查已有条目不变。

识别键只含原图、来源与实际请求卡的服务商 id、角色、协议、地址、认证和模型；显示名称、尺寸标签以及选择器的显示文字不入键，同一有效模型的默认/显式选择共用结果。本地识别按安装状态和模型版本失效。并发同键识别共享一次请求；失败/取消不缓存，显式「重新识别」清该键后调用一次。视觉配置只参与内存 SHA256，不把认证正文写入键、草稿或证据。

## 内存和会话

主线程输入与 Worker 共用全局两图 LRU，解码/识别准备阶段即淘汰最旧空闲图；每个阶段缓存和主线程输入缓存也最多保留 2 张原图；Worker 按验证过的原图文件哈希复用，直接像素 API 则使用尺寸和 RGBA SHA256。空闲 Worker 最多 2 个；已有在途任务不因第三个请求被终止，完成后立即收缩。取消/工作线程错误直接终止该图 Worker 并丢弃该图缓存。释放单个候选只释放拟合会话和检查点，阶段缓存继续供恢复使用。

常量：`STRUCTURED_STAGE_CACHE_BYTES=768MiB`（每 Worker 的阶段缓存和拟合会话合计预算）、`STRUCTURED_INPUT_CACHE_BYTES=256MiB`（主线程解码/识别）、`STRUCTURED_RETAINED_BYTES=1GiB`（全客户端合计，含 Worker 报告和主线程检查点）。先淘汰最旧整图，单图超过阶段预算再淘汰最旧阶段。每个 Worker 和主线程均最多保留 2 个候选检查点；有界拟合/指纹缓存沿用原限制。

初测 512MiB 阶段预算时，启航会话额外保存了局部拟合不读取的 `purified.coverages`，单份主线程检查点约 253MB。现在会话仅保留实际读取的 sources、补全、sourceLabels 和 masks，单份约 22MB；主色完整数据仍由分层缓存保留。完整输出还独立保存这份轻量恢复状态，前置条目被 LRU 淘汰后仍可直接恢复会话；回调 `RefitIntermediate.purified` 改为可选，现有调用者只读取轻量字段。新增回归先删除主色/笔触条目，再验证完整命中和局部调节逐字节一致。初测改叠放后的 Worker 保留量约 692MiB，故将该预算定为 768MiB，全客户端仍受 1GiB 总预算约束。内存计数按 TypedArray/ArrayBuffer 字节、字符串、对象和数组槽估算；这是保留数据预算，**不是整个 JS 进程或计算期间的硬堆上限**。瞬时工作数组、克隆过程和待 GC 对象会增加峰值，见下表。

旧草稿格式只允许 0.5/1/1.5 三档全局容差，管线本身允许 0.5–1.5 连续容差。0.75 的 Worker 验收返回完整原始结果并缓存阶段，不创建格式不支持的拟合草稿；UI 和草稿格式不扩展。现有三档的检查点、回开和 fingerprint 拒绝语义保持。

## 真实 Worker 性能

隔离 Chromium，原始尺寸，几何部件来源，CPU 回评，产品并行拟合子 Worker；不含面板保存预览/落盘和模型识别时间。启航未固定颜色数；结构优化自动。与同一轮冷启动对照，详见 `stage-cache-bench.json`。测量期间还在执行离线等价/检查任务，绝对时间会有调度噪声。

| 图片 | 整跑 | 改容差 1→0.75 | 改叠放 | 改颜色数为 6 | 同设置再次重建 | 常驻 Worker 峰值 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 启航 3840×1584 | 35.452s | 9.547s（26.93%） | 35.303s | 32.680s | 0.110s | 1818.13MiB |
| 秋日 407×709 | 12.773s | 2.520s | 28.635s | 14.267s | 0.146s | 379.12MiB |

峰值每 350ms 用 CDP `Runtime.getHeapUsage` 的 `usedSize+backingStorageSize` 采样，仅统计常驻根 Worker，不含并行拟合子 Worker、主线程和浏览器进程；不把缓存估值冒充真实峰值。连续 10 次重建每次强制 GC 后采样，启航 511.34→511.07MiB，秋日 118.10→115.80MiB；第 4–10 次范围分别仅 0.014/0.011MiB，无持续增长。两张图重复重建都小于 2 秒，启航改容差小于整跑 50%。叠放和颜色数确实使主色失效，因此不保证提速。

## 测试协议说明与已知限制

- `test-vector-structured-client.mjs`：假 Worker 输入原来是 `{}`，没有可计算的原图哈希。给 a/b/c 显式提供不同 `sourceHash`，继续逐条保留原来的在途任务淘汰和六种取消竞态断言。
- `test-vector-parts-vision-runtime.mjs`：同图同配置现在必须复用识别，旧的“修改桩失败开关后再次点开始就调用模型”已不成立；失败场景改为点「重新识别」。新增重复重建零请求/零新增结构 Worker，以及显式刷新一次请求断言；原隐藏/改名/恢复/取消/失败/三主题/窄窗断言保留。
- 同一真实界面桩测试还核验服务商改显示名后零新增请求；先复现了旧键将显示名计入而多请求一次的失败，再从键中排除纯显示字段。原图哈希、模型、协议、地址和认证仍参与识别键。
- `bench-vector-vspeed.mjs` 原脚本默认对照 `2f6083e`，该历史版本与本任务 `eccc189` 的输出已不同（原命令退出 1）。新增 `test-vector-structured-stage-cache-baseline.mjs` 只读 `eccc189`，在 G 盘临时副本中替换基线引用及报告标签，不修改原脚本或 SHA/完整 metrics 断言；之后用原 bench 的 `--compare=p14-baseline` 核验本轮改动。
- parity 原回归所需 `docs/qa/svg-structure-20261103/semantic-baseline.json` 和 `docs/qa/structured-speed-20261103/semantic-baseline.json` 均不在本工作区。原命令因第一处 ENOENT 退出 1；没有越界去主仓读取，也没有重录、放宽或跳过其断言。
- 五图缓存等价矩阵使用真实原图；画板 1–3 使用随工作区复制的 GSAM 掩码。秋日没有提供 GSAM，采用两块固定本地识别桩验证缓存合同，不宣称识别质量；启航至少验证容差和优化切换。全部缓存条目在运行前后做内容哈希，比较 svg、plan、parts、metrics 的序列化字节。
- 旧 refit 的 45 组真实部件回归通过。完整矩阵 34 项已全部执行：32 项的四份输出逐字节一致，2 项冷热均拒绝，不能算通过。画板 1 六色超过 20MB；画板 2 六色出现 `part-shoelace-2-lace-7 无填充轮廓`。两项均已在只读 `eccc189` 上独立复现（`stage-cache-limit-baseline.json`、`stage-cache-limit-画板 2.json`），不扩大门禁、不改算法。独立 Node 测试进程使用不同 G 盘缓存和日志，未使用智能体。全部运行的缓存完整性和 A→B→A 字节/完整命中检查通过，SKIP=0。没有真实付费请求、MOMO 启动/重启或原生桌面验收。

## 变更文件

| 文件 | 变化 |
| --- | --- |
| `src/core/vectorRebuild/structured/stageCache.ts`（新增） | 分层键、深拷贝、容量/LRU、真实内容哈希、输入及并发识别缓存 |
| `src/core/vectorRebuild/structured/pipeline.ts` | 原计算顺序拆为阶段命中/计算，完整输出保留轻量会话状态 |
| `src/core/vectorRebuild/structured/refit.ts` | 会话恢复走阶段缓存，检查点移除未读取的大数组，保留 fingerprint 核验 |
| `src/core/vectorRebuild/structured/client.ts`、`structuredWorker.ts` | 同图常驻 Worker、两图统一 LRU、预算、单会话释放和保留量报告 |
| `src/core/vectorRebuild/runner.ts` | 复用解码/识别、刷新接线、复用阶段和节省时间进度 |
| `src/modules/canvas/VectorRebuildPanel.tsx`、`VectorPartsStatus.tsx` | 现有位置增加「重新识别」，进度保留复用说明，无样式或布局重排 |
| `scripts/test-vector-structured-stage-cache.mjs`（新增） | 单元及五图真实冷热/回切/缓存完整性矩阵；拒绝不算结果比较通过 |
| `scripts/test-vector-structured-stage-cache-bench.mjs`（新增） | 实际常驻 Worker 耗时、CDP 峰值和十次内存稳定性 |
| `scripts/test-vector-structured-stage-cache-baseline.mjs`（新增） | 用任务基线运行原 bench，不改断言 |
| `scripts/test-vector-structured-stage-cache-limit.mjs`（新增） | 只读任务基线复现既有拒绝，支持指定夹具和预期错误 |
| `scripts/test-vector-structured-client.mjs`、`test-vector-parts-vision-runtime.mjs` | 按上文适配新协议及增加识别复用/刷新断言 |
| `docs/qa/p14/v1/` | 本说明、汇总 JSON 和三主题截图 |

## 最终验收

| 命令（均在本工作区、G 盘缓存） | 退出码 | 结果 |
| --- | ---: | --- |
| node scripts/test-vector-structured-stage-cache.mjs --unit | 0 | 阶段键、深拷贝、哈希、轻量会话独立恢复/指纹拒绝、统一两图 LRU/预算、并发识别桩及刷新 |
| node scripts/test-vector-structured-stage-cache.mjs | 1 | 34 项完成，32 项输出等价、2 项既有拒绝，SKIP=0 |
| node scripts/test-vector-structured-stage-cache-bench.mjs | 0 | 实际 Worker 两项速度目标和十次内存稳定 |
| node scripts/test-vector-structured-checkpoint.mjs | 0 | 克隆检查点/恢复 |
| node scripts/test-vector-structured-client.mjs | 0 | 在途请求淘汰/取消竞态 |
| node scripts/test-vector-structure-optimize-off-baseline.mjs | 0 | 四种透明/叠放组合的旧字节基线 |
| node scripts/test-vector-structured-parity.mjs | 1 | 缺少上文两份历史语义基线 |
| node scripts/test-vector-structured-refit.mjs | 0 | 45 组真实部件、恢复/拒绝、单侧保护、持久化和撤销 |
| node scripts/bench-vector-vspeed.mjs --compare=p14-baseline --tag=p14-after | 0 | 两张真实图相对 eccc189 的 SVG SHA 和全部 metrics 一致 |
| node scripts/test-vector-parts-vision-runtime.mjs | 0 | 识别复用/显示名修改零请求、强制刷新、恢复、三主题和窄窗 |
| tsc --noEmit | 0 | 最终代码通过 |
| npm run build -- --configLoader runner --outDir work/build-cache/p14-v1/dist | 0 | 最终代码构建成功；原有 chunk size 提示保留 |
| stage-cache-baseline / stage-cache-limit 辅助脚本 | 0 | 原 bench 的任务基线、画板 1/2 既有拒绝均已实跑 |

| 夹具 | 实际输出等价 | 未通过 |
| --- | ---: | --- |
| 秋日（本地识别桩） | 8/8 | — |
| 画板 1（GSAM） | 7/8 | 六色结果超过 20MB |
| 画板 2（GSAM） | 7/8 | 六色鞋带无填充轮廓 |
| 画板 3（GSAM） | 8/8 | — |
| 启航（几何） | 2/2 | — |

详细命令/退出码和文件清单见 [summary.json](summary.json)，逐项等价证据见 [stage-cache-results.json](stage-cache-results.json)，性能原始采样见 [stage-cache-bench.json](stage-cache-bench.json)。未提交、未推送。

## 清理状态

自动审批审查拒绝了对 `work/build-cache/p14-v1` 的递归删除，工具仅返回 `blocked by policy`，未提供更具体原因；清理命令没有执行。未换工具、命令或权限模式绕过。该目录保留约 323.04MiB 临时构建/测试产物，详见 [cleanup.json](cleanup.json)。源码、夹具与共享依赖未执行删除。
