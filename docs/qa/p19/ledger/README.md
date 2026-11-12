# P19-ledger：画布关闭后收起 Agent 任务记录

基线 `948e1d76`。仅修改本工作区，没有提交、推送、读取用户 AppData，或启动、重启原生 MOMO；没有真实模型、网络、GPU、OCR、ComfyUI 或 Rust 验收。

## 实现

- 热文件仍为 `agent-runtime.json`。冷索引为 `agent-runtime-archive.json`，每张画布使用两份轮换文件；启动只读轻量索引，不读已收起任务的正文。
- 迁移前保存独立的 `agent-runtime.pre-cold-<日期>.json`。画布清单必须先加载，保护模式不迁移。关闭、恢复、彻底删除先严格保存画布归属，再进入任务记录的串行迁移通道。
- 每条任务保存为固定键序的 JSON 字符串；核验的是这个字符串的逐字节往返，数组、字段和值不改。固定键序用于兼容原生 JSON 存储重排对象键，不比较外层文件的缩进或键顺序。恢复保留单条任务的全部内容和同画布任务的相对顺序。
- 先写目的文件并重新打开读回核验，再移除来源。迁移期间热文件写入带 SHA-256 前后证明；仅匹配证明的备份可以修复该次中断，普通热文件读取失败仍拒绝覆盖。相同任务两边内容一致时去重并记日志，不同内容或版本保留双方证据并报错。
- 普通更新中的原有冻结、历史和调用守卫没有放宽。冷索引额外保存任务 ID、节点归属、原始调用及图片请求 ID，继续阻止跨冷热记录重复认领；不需要读取冷文件正文。
- 关闭前检查未结束任务，未经确认不修改画布。确认后先停止并等待进行中工作的最后写回；五秒仍未能结算则保留热记录、提示重试。彻底删除画布只标记冷记录的画布已删除，不删除花费和调用记录。
- 历史卡片显示“含 N 个 Agent 任务记录（已移出内存）”；恢复后原任务卡正常显示。对话中的冷任务引用和直接查询返回“该任务所在画布已关闭，恢复画布后可查看”。

执行引擎的懒加载入口放在 `App.tsx` 的组装阶段；画布 Store 和轻量索引不反向导入完整任务引擎。两份测试发现并修正的依赖边界问题见 [依赖审查](core/dependency-review.md)。

## 修改文件

| 文件 | 作用 |
| --- | --- |
| `src/core/agentRuntime/coldStorage.ts`（新增） | 冷文件、轻索引、读回校验、中断恢复、冲突证据和跨冷热归属检查 |
| `src/core/agentRuntime/boardLedger.ts`（新增） | 轻量状态、画布与任务宿主的接口、运行结算接口 |
| `src/core/agentRuntime/store.ts` | 启动迁移、专用串行通道、冷任务查询提示；普通更新保留全部原守卫 |
| `src/core/persist.ts` | 新增重新开盘读取及资源释放选项，避免冷文件停留在原生缓存 |
| `src/core/stores/boardStore.ts` | 关闭、恢复、删除改为可等待的严格保存流程，确认和重试保护 |
| `src/core/agentRuntime/runtime.ts`、`goalSupervisorHost.ts` | 登记运行结算回调，最后的调用记录保存完成前不移出 |
| `src/App.tsx` | 按需装配任务宿主的入口 |
| `src/modules/shell/Titlebar.tsx`、`shell.css` | 关闭确认、历史数量、异步状态、失败重试、窄窗适配 |
| `src/modules/agent/AgentRunFeed.tsx` | 冷任务提示，恢复后继续展示原任务卡 |
| `docs/使用说明/MOMO画布管理-使用说明.md`（新增） | 画布与任务记录的操作说明 |

新增 `scripts/test-agent-cold-storage.mjs`、`test-agent-cold-storage-persist.mjs`、`test-board-agent-cold-storage-integration.mjs`、`test-board-agent-cold-storage-ui.mjs`，以及 `scripts/bench-agent-cold-storage.mjs`。

既有测试只调整以下边界，没有降低业务断言或修改预期失败登记：

- `scripts/qa/ui-fixes.{mjs,tsx}` 等待新的异步保存/恢复/删除完成，再执行原数量与保护断言。
- `test-agent-canvas-layout.mjs`、`test-agent-derived-sections.mjs` 补纯注册端口；未授权执行仍明确抛错。
- `test-agent-conversation-ui.mjs`、`test-agent-persistent-conversation-continue.mjs`、`test-agent-feed-{codex-recovery,stop-during-continue}.mjs` 补稳定的空冷索引订阅端口。旧 `conversation-ui` 的原预期失败仍保留。
- `test-agent-comfy-parameters.mjs`、`test-agent-conversation-image-count.mjs`、`test-agent-image-request-persistence.mjs` 显式隔离未装配的画布宿主，保持原热记录/持久化断言；共享 loader 的 mapped-store 两项沿用此边界。
- `test-agent-codex-receipts.mjs` 的 AST 宿主绑定真实的新守卫和真实冷存储实例，禁止介质 IO，原断言保留。
- `test-agent-script-narrative-review.mjs`、`test-agent-video-context-group-batch.mjs`、`test-board-passive-measurement-persistence.mjs` 把硬编码主仓路径改为当前工作区，断言不变。
- `scripts/qa/agent-p18-g2.tsx` 先完成隔离来源的真实画布初始化，再注入与任务一致的完整清单。旧入口只置 `loaded`，会被新的加载顺序覆盖；新增归属检查，原任务、界面、撤销、三主题、定位、窄窗与 30 秒门槛均不变。

唯一调整的新故障断言：恢复的热文件和索引均已提交后，最后清空旧冷文件失败，必须保留并返回已提交的新热状态、记录清理失败；其余必需保存阶段仍拒绝并独立重载核验。理由和 RED 记录见 [核心验收](core/README.md)。

## 验证

| 命令/范围 | 结果 |
| --- | --- |
| `node scripts/test-agent-cold-storage.mjs` | 根端独立 32/32，退出 0；全部写入边界、主文件损坏/缺失、保护模式、冲突与跨冷热唯一性及正向路径 |
| `node scripts/test-agent-cold-storage-persist.mjs` | 根端独立 3/3，退出 0；真实适配层＋原生缓存替身，确认读回来自磁盘、句柄已释放 |
| `node scripts/test-board-agent-cold-storage-integration.mjs` | 根端独立 3/3，退出 0；同图完整画布/任务 Store 及真实迁移实现 |
| `node scripts/test-board-agent-cold-storage-ui.mjs` | 10/10，退出 0；三主题、390px 窄窗、恢复卡片，9 张截图，0 横向溢出/浏览器错误 |
| 完整 `--bundle-check` | 退出 0；483 个可还原入口成功，0 失败，183 个无法静态覆盖，80 个成功入口存在部分覆盖限制 |
| `npx tsc --noEmit` | 退出 0 |
| `npm run build -- --configLoader runner --outDir work/build-cache/p19-ledger/dist` | 退出 0；保留既有大 chunk 提醒 |
| `--family=agent --full --no-cache` | 原全族退出 1：171 通过、8 预期失败、75 失败。唯一新增问题为上述 QA 初始化；修正唯一夹具后该单项退出 0，其余产品源码不变。最新逐项为 172/8/74，相对基线无未解决新增失败 |
| `--family=board --full --no-cache` | 8/8，退出 0；基线为 6/6 |
| 修正 QA 入口后的单项 `--bundle-check` | 1 个入口成功、0 失败，退出 0 |

完整预检以 QA 进程的 8GiB JS 堆上限运行，没有修改全局配置、断言或超时。预检只链接静态可还原的入口，不等于全部测试执行通过。最初依赖调整期间的预检/回归是诊断记录，不能替代冻结版结果。

全族、第一次失败复核及修后成功复核的原始退出码均保留，没有将原全族改记为退出 0。只复用未变化产品和未变化测试的既有结果；唯一夹具的差异、前后 SHA、补跑及最新逐项对比见 [回归记录](regression/README.md)与 [最新对比](regression/latest-verification-comparison.json)。

工作区内只读的原生副本共 128 个任务、80 个画布身份；基线和当前原校验器均通过，原副本 SHA-256 不变。此检查不是原生文件系统迁移或桌面验收。

## 性能

使用完整基线/当前 Store、原校验器和 G 盘真实隔离 JSON，5 轮交错取中位数。合成 128 个任务，其中 113 个属于 14 张关闭画布，15 个属于打开画布。没有伪造实际收费记录，也没有连接应用或 AppData。

| 指标 | 迁移前 | 迁移后 |
| --- | ---: | ---: |
| 记录启动加载/校验/恢复 | 74.41ms | 17.77ms |
| 一次 `changeAgentRuns` | 225.30ms | 32.48ms |
| 单步写盘字节数 | 28,194,411 | 3,304,056 |
| 热记录 JSON 字节数 | 14,097,196 | 1,652,021 |
| 轻量索引 JSON 字节数 | 0 | 13,949 |
| 热记录和索引合计 | 14,097,196 | 1,665,970 |
| 热任务数 | 128 | 15 |

计入索引后数据量减少 **88.18%**，单次写盘量减少 **88.28%**。一次性迁移 7818.45ms。前后都保留备份＋主文件两次普通写入；没有省略保护来提速。这里是记录的序列化数据量，不是进程 RSS，加载耗时也不是整个 MOMO 启动耗时。原始样本、命令、源码 SHA 和测量边界见 [性能报告](core/performance.md)。

## 剩余范围与临时文件

未进行真实用户 14 张画布的关闭或原生冷文件迁移；需由主仓合入后在已授权的真实环境验收。未运行整套产品回归及真实模型/GPU/OCR/ComfyUI 测试；基线中缺少历史夹具的项目仍需主仓补跑。

删除生成中间文件的清理操作被执行策略拒绝，工具只返回 `blocked by policy`；没有改用其它工具强行删除，也未继续递归清理。8 个生成的测试模块已通过可逆移动保留在本工作区 G 盘缓存，证据目录只保留结果、日志和截图。任务缓存与基线快照共 1,498,595,276 字节仍保留，手动清理释放 0 字节；不包含应保留的只读原生副本或共享依赖缓存。缓存清单见 [保留状态](regression/cache-retained.json)。
