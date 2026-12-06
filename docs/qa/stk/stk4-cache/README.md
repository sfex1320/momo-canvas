# stk4-cache 回归缓存

基线：`19d1aa59`。最终 13 项相关测试全部退出 0；离线真实副本验收退出 0。未提交、未推送，未修改 `src/**`、Rust、依赖、策略登记或 AGENTS.md。

## 结果与存储语义

真实副本从 **217,388,896 字节（217.39 MB）降到 37,840,659 字节（37.84 MB）**，缩小 82.59%，低于 60,000,000 字节门槛。MB 按 UTF-8 文件字节 / 1,000,000 计算，和 JSON 字符数不同。

- 磁盘新增 `storageFormat: shared-records-v1`；原有 `schemaVersion: 2` 保持兼容。新旧完整数组、旧共享清单都可读取；未知存储格式、坏 JSON 安全地成为冷缓存。
- 文件记录跨清单共享（33,477 条），字段顺序和其余字段进入 65 个模板，包含原因、种类、访问方式、来源及扩展字段。相同原始哈希省略值，由模板保留“字段存在/不存在”的差异；不同原始哈希完整保留。
- 指纹证据共享 49,131 个键值对；各清单仅存编号。完整依赖清单保留原 SHA-256 校验；证据内容另存校验和，因为旧 entriesRef 有些包含夹具元数据，不能直接拿还原对象哈希代替。坏编号、合法编号误替换、缺表或损坏校验都会失去复用资格。
- 读取后移除磁盘辅助表，恢复原有完整结构。真实副本的 **889 条 tests、897 组 fingerprintEvidence、745 组 dependencyFiles 及全部原有顶层元数据逐条深相等**。夹具 SHA-256、大小、mtime 均不变。
- `--explain-cache` 的旧/新格式命中及完整逐路径变化由 `test-p19-integ-cache-size.mjs` 比较；`--inputs`、`--list`、`--dry-run` 的默认/verbose 完整输出由 80,000 文件规模 CLI 测试验收。驱动和新增存储模块本身仍属于各项指纹；合入后首次整套冷跑符合原规则。

各顶层键前后大小（值的紧凑 JSON UTF-8 字节；总文件还包含键名及标点）：

| 键 | 改前字节 | 改后字节 | 改后条目 |
| --- | ---: | ---: | ---: |
| `schemaVersion` | 1 | 1 | — |
| `node` | 10 | 10 | — |
| `updatedAt` | 26 | 26 | — |
| `fingerprintEvidence` | 54,510,118 | 3,303,317 | 897 |
| `tests` | 23,949,605 | 23,949,605 | 889 |
| `dependencyFiles` | 138,929,046 | 2,472,875 | 745 |
| `storageFormat` | — | 19 | — |
| `fileRecords` | — | 2,955,835 | 33477 |
| `fileMetadata` | — | 11,240 | 65 |
| `evidenceEntries` | — | 5,027,354 | 49131 |
| `evidenceChecksums` | — | 120,199 | 897 |
| **整个文件** | **217,388,896** | **37,840,659** | — |

## 超限与恢复

默认 200,000,000 字符安全上限不变；先压缩并回收不再引用的旧指纹、依赖表项。仍超限才依次尝试：

1. 删除入口已不存在的历史测试记录（根据完整工作区的实际入口文件判断，不能把单项/family/quick 的选择当全集；访问状态不明确时保留）。
2. 删除本轮同一个测试已更换分片数的旧分片记录。
3. 删除本轮以外原本不可复用的失败、超时或明确失效记录。

每一级后重新计算并尝试原子写入，足够就停止。保护本轮记录、仍存在但未选择的有效测试、tsc/build；不清理任何输入、日志、夹具或其他文件。仍超限保留旧缓存原文件，终端和 summary 同时写明：**“本次结果未进缓存，下次将重跑 N 项”**，summary 另有 written / rerunCount / uncachedTests / pruned。N 是本轮已经完成但尚未成功保存的可复用执行项数量，分片分别计数；每轮必跑项不计入该缓存损失数量。拒写时 pruned 是候选清理数，旧文件并未被这些候选修改。

成功落盘只清除该次快照中的待保存项，保留写入期间新完成的并发结果。新增确定性测试复现了旧逻辑误报 0 项，修复后为 1 项；恢复时 A 命中、只重跑未保存的 B，且清掉过期拒写状态。

这是回归命令行工具改动，应用界面无变化；入口沿用原驱动，状态与提示位于终端、summary，因此不涉及产品界面、使用说明或主题截图。

## 性能实测

Node v24.14.0，独立子进程、各路线交错串行测 3 次。基线直接从 `git show 19d1aa59:scripts/run-p13-integ.mjs` 提取原缓存函数，和新实现使用相同的 JSON 原子写入器。读包含文件读取、解析和完整还原；两条写路径都先用同一基线读取器加载同一个原始副本，再计编码、容量检查及落盘。基线写入测量显式允许 10 亿字符，仅用于测量原实现可成功落盘的路径，生产上限没有调高。

| 操作 | 改前耗时中位数 | 改后耗时中位数 | 改前最高峰值内存 | 改后最高峰值内存 |
| --- | ---: | ---: | ---: | ---: |
| 读取 | 3.152 s | 2.519 s | 1531.21 MB | 496.81 MB |
| 写入 | 5.839 s | 4.065 s | 1532.47 MB | 1532.02 MB |

耗时分别下降 20.1% / 30.4%。内存使用 resourceUsage.maxRSS，表内取三次观测的最大值，包含整个子进程的输入加载；写入峰值因此主要由共同的旧格式加载阶段决定。三次最高耗时也均低于基线。原始测量、各键字节数与夹具只读证据见 [benchmark.json](benchmark.json)。

复现离线验收（TEMP/TMP/TMPDIR 都设为当前工作区 `work/build-cache/stk4-cache`）：

`node scripts/qa/benchmark-results-cache.mjs --fixture=work/build-cache/stk4-cache/results-real.json --out=work/build-cache/stk4-cache/final-benchmark`

转换文件留在 `work/build-cache/stk4-cache/final-benchmark/results-compacted.json`（不入库）。证据目录只保存小型 JSON 和本记录，不复制大缓存。

本目录（`docs/qa/stk/stk4-cache/`，worker 原写在 stk3-cache）的 `verification.json`、`benchmark.json` 命中现有 `.gitignore:147` 的 `docs/qa/**/*.json` 规则，均已实际写入本工作区；交接时请连同本记录保留。需要将这两份小型证据入库时应精确强制添加它们，未修改全局或项目忽略配置。

## 测试与命令

串行通过驱动 API `createPlan → estimatePlan → runPlan` 选取下表 13 项，参数 `--normal --skip-build --no-cache`，覆盖 lane=serial、外层 jobs/browserJobs=1，QA 3560–3579（已检查不在 Windows 排除端口中）。这避免 CLI 自动附加不属于本任务的其他产品冒烟。没有执行整套回归。现有驱动自测中的默认 full/normal 合同断言保留；p16 输出自测内部临时入口的正常/故障预检也原样保留，未另跑全仓 bundle-check。

| 测试 | 最终退出码 | 最终耗时 s |
| --- | ---: | ---: |
| `test-integ-cache-storage.mjs` | 0 | 0.788 |
| `test-integ-cache-persist.mjs` | 0 | 1.772 |
| `test-p19-integ-cache-size.mjs` | 0（首轮 1，定向复跑 0） | 3.800 |
| `test-p19-integ-list-size.mjs` | 0 | 2.552 |
| `test-p14-integ-runner.mjs` | 0 | 50.410 |
| `test-p16-integ-runner.mjs` | 0 | 2.367 |
| `test-p18-integ-outside.mjs` | 0 | 3.931 |
| `test-p18-integ-deps.mjs` | 0 | 170.129 |
| `test-integ-compiled-driver.mjs` | 0 | 7.736 |
| `test-integ-compiled-fingerprint.mjs` | 0 | 0.673 |
| `test-integ-compiled-access.mjs` | 0 | 4.763 |
| `test-p13-integ-driver.mjs` | 0 | 38.676 |
| `test-p16-integ-output.mjs` | 0 | 150.792 |

初轮 12 通过 / 1 失败（整体退出 1），失败原因仅为本轮新加的名单断言误要求并发完成顺序固定。修正后仅复跑该项退出 0：

`node scripts/run-p13-integ.mjs --normal --skip-build --no-cache --family=p19 test-p19-integ-cache-size.mjs`

其余 12 项对应同一份未改动的生产补丁，未机械重复测试。完整命令参数、每项日志路径、源码 SHA-256 和初轮/复跑结果见 [verification.json](verification.json)。外层对嵌套合成子进程的依赖采集有保守回退提示，测试内部仍严格核对自己的依赖采集和缓存命中，不把回退提示当成验收通过的依据。

新增测试先验证旧实现不能压缩（1,787,051 / 1,781,551 字节，退出 1），修复后合成样本 90,627 字节并严格往返通过；合法证据编号误替换、并发待保存漏计也分别先复现失败，再修复通过。所有子进程均通过驱动的 close 等待完成后才启动下一组；全局进程枚举权限不足，未扫描、终止或重启其他会话进程。

## 文件及断言调整

- `scripts/run-p13-integ.mjs`：接入共享存储，超限分级清理、明确未缓存状态、按写入快照结算待保存结果；新增可注入的 cacheWriter 作为确定性 IO 延迟验收边界。
- `scripts/qa/results-cache.mjs`：纯缓存编解码、完整性检查、原有说明摘要和容量计数、分级淘汰。
- `scripts/qa/benchmark-results-cache.mjs`：真实只读副本逐条比对、60 MB 门和独立进程性能实测。
- `scripts/test-integ-cache-storage.mjs`：重复文件、相同/不同/缺省原始哈希、各种原因和未来扩展字段；损坏引用；旧格式；分级淘汰与原文件保护。
- `scripts/test-integ-cache-persist.mjs`：并发写入丢失待保存计数的确定性复现及恢复。
- `scripts/test-p19-integ-cache-size.mjs`：旧样本从正式 reader 还原，避免把新的索引误当完整对象；坏哈希样本改为篡改真正共享记录的 SHA，仍严格要求保守回退；增加终端/summary 的 N 和完整名单断言，名单比较保留所有成员及数量，完成顺序不属于并发合同。其余既有断言、阈值、容量边界、原文件保护、命中/解释深比较均未放宽。
- 本目录（`docs/qa/stk/stk4-cache/`，worker 原写在 stk3-cache） `README.md`、`verification.json`、`benchmark.json`：计划、执行和审查证据。

实施计划全部完成：失败复现 → 编解码与清理 → 定向回归 → 真实副本比对与性能 → 证据核验。没有缺夹具或未解决失败；无需调整 `scripts/qa/p18-integ-outside.json`。请 Claude 合入后在主仓按约定执行首次整套冷回归；本 worker 未做产品构建、原生 GUI、真实显卡/ComfyUI/OCR/网络或付费模型验收。
