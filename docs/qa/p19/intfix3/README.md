# P19 intfix3 验收记录

基线 **854c19b3（snap9）**，工作区 `G:/Project/momo-wt/p19-intfix3`。本轮只改三个脚本：

- `scripts/test-enhance-visibility.mjs`：等待真实首次初始化，注入 `loaded:true`；补齐页面内存存储桩的关闭、重开和写后读回。
- `scripts/test-enhance-seedvr-video.mjs`：等待真实首次初始化，再注入 `loaded:true`。
- `scripts/run-p13-integ.mjs`：限制为每次遍历最多 16 个并发元数据请求，保持原深度优先顺序；在同一计划快照内复用相同文件行与夹具摘要；仅给 P16 输出压力自测 900 秒预算。

产品、Rust、`deps-hook.mjs`、`shard.mjs`、`p13-integ-policy.mjs`、`p18-integ-outside.json` 和 intfix2 的文件均未改。`test-p16-integ-output.mjs` 与基线原文件一致，8 万次真实写入、原清理、全部 30 条 assert 源码行均未改；两项浏览器测试合计 57 条 assert 行未改。所有改动保留 CRLF。没有 UI 变化，因此不新增使用说明。没有提交、推送或调用外部编码服务。

## 浏览器节点被覆盖

已复现调用链：`runFlow → runSequence → loadAgentRuns → readAgentLedgerBoards → board.init`。旧夹具绕过 App 启动直接注入节点，却仍为 `loaded:false`；首次空存储初始化稍后把节点替换为空画布。固定等待毫秒数不能保证时序，修复为先 `await useBoard.getState().init()`，再注入原夹具和 `loaded:true`。

| 浏览器测试 | 修前退出码 / 耗时 | Worker 修后 | 主端独立复跑 |
| --- | --- | --- | --- |
| visibility | 1 / 17.832 秒；首检前 undefined.data | 0 / 35.721 秒，10 项 | 0 / 71.958 秒，10 项 |
| seedvr-video | 1 / 36.484 秒；9/10 通过 | 0 / 35.601 秒，10 项 | 0 / 90.560 秒，10 项 |

visibility 的 init-only 探针保住了节点，但暴露旧 Tauri 桩未支持 `plugin:resources|close` 和写后读回（get 恒为 null）。只补 close 后又确定性得到“保存后核对不一致”。最终用页面 Map 按存储路径/key 保留克隆值，不访问原生文件、不跳过账本检查。详见 [浏览器根因、探针和截图](browser/findings.md)。

### 产品侧风险范围

受控延迟三案均通过：初始化前直接注入会被覆盖；先 init 后注入保留；真实 App 在 boards 读取阻塞期间没有画布和添加入口，放行后快速添加节点、再加载任务记录仍保留同一节点。`App.tsx` 先等包含 board.init 的 Promise.all，再等 loadAgentRuns，最后 setReady；未 ready 仅显示加载页。

本轮未复现正常 App 已显示画布后快速操作丢失。真实风险前提是嵌入片段组件或程序入口在首次 init 完成前直接写 store。建议这类入口先 await init；只改 loaded 标记不足以保证安全。本轮按要求不改产品代码。结论来自空内存存储的浏览器组件与延迟夹具，不代表原生 Tauri 或真实大磁盘数据已验收。

## 驱动耗时与输出一致性

相对 P18 提交 `948e1d76`，本快照的驱动、指纹 helper、P16 自测原文件均未改；不是本轮新加了源文件重复读取逻辑。原驱动已有文件内容哈希 memo。主要成本为顺序 lstat/readdir、每项重新组装同一输入行、重复序列化/哈希同一夹具摘要，以及压力自测自身大量建文件和回收。保守模式遍历 docs/qa 的元数据（大小/mtime/link），没有逐个读取所有 QA 文件内容；每个新 CLI 都重新收集。诊断计数与 CPU 摘要见 `driver/profile-summary.json`。

全量计划的测试发现数量增加了工作量；P16 的合成项目始终只有 6 个测试，不能把它的超时归因于主仓测试数。未找到 P19 新引入的驱动源码退化，本轮测到的是既有大量 I/O 在当前环境中越过固定预算。没有本工作区内的 P18 对等耗时证据，不能确定过去机器/文件系统/并发条件的具体差异。

本工作区发现 735 项，计划 792 个执行项；基线 docs/qa 有 434 个跟踪文件。遵守工作区边界，未读取主仓未跟踪的海量 QA 证据，因此下表是当前快照规模，主仓真实证据树还需复测。固定同一环境、文件树和缓存记录，排除本任务证据目录后测得：

| 命令 | 旧算法秒 | 优化后秒 | stdout 字节 | 字节比较 |
| --- | ---: | ---: | ---: | --- |
| `--explain-cache` | 33.591 | 25.552 | 485,035 | 相等 |
| `--dry-run` | 27.427 | 20.351 | 1,159,394 | 相等 |
| `--inputs` | 27.436 | 19.847 | 1,159,393 | 相等 |

上表比较的是性能改动（预算配置统一为旧值），没有删字段、截断或归一化输出。最终单独将 P16 的 `timeoutMs` 从 300000 明示为 900000；这是最终计划中有意新增的预算差异，不改变缓存输入或业务断言。最终代码的 `--explain-cache` 再次逐字节核对见 `driver/stable-modes-final.json`。

### 8 万文件固定状态比较

原算法仅重定向相对 imports 与 import.meta.url 到真实 scripts 路径，使两种算法读取完全相同的最终驱动字节、环境、缓存记录和文件树，排除脚本副本路径/自身 SHA 的干扰。没有改比较对象的任何输出字段。基线源码归档 `driver/original-runner.mjs.gz` 与 Git 基线按换行归一核验一致。

| 项目 | 旧算法 | 优化后 |
| --- | ---: | ---: |
| createPlan | 36.504 秒 | 8.105 秒 |
| explainCache（计划生成之后） | 1.145 秒 | 1.079 秒 |
| 完整计划字节 | 37411449 | 37411449 |
| 完整缓存解释字节 | 103337698 | 103337698 |

完整计划（含每项缓存指纹）及完整 verbose 缓存解释均通过 Buffer/字符串逐字节断言。两侧原始输出以 gzip 无损归档 `driver/plan-{baseline,optimized}.json.gz`、`driver/compare-{baseline,optimized}.json.gz`，解压 SHA256 和长度见 `summary.json` / `driver/comparison.json`。

### P16 的专属预算

这项验证输出体积和内容，不验证文件系统速度。原样自测在修前最终退出 0，但耗时 396.352 秒，300 秒预算不合格；仅优化驱动后仍为 367.393 秒。原样诊断副本实测：扩容 1000→80000 用 120.647 秒，全部检查到 265.943 秒完成，通用清理再用 247.804 秒，总进程 514.111 秒。它无法可靠满足 300 秒，单靠加快 explain 不足以覆盖建/删文件成本。

最终保留原样压力夹具和全部门槛，只给这一项 **900000ms**；其他测试默认/既有长任务预算不变，并用 createPlan 验证 P18 仍为 300000ms（`driver/budgets.json`）。按本任务不改 policy 的约束，覆写放在驱动 createPlan。最终原样命令：0 / 502.034 秒，未超过 900 秒预算。

16MiB maxBuffer、80000 文件、39500 新增路径、10 条样例/39490 省略、128KiB 紧凑输出、完整超 16MiB 与 50000 字错误等阈值全保留。没有改预期失败登记，没有把超时/跳过当作通过。早期测量器的 `code:124/timedOut` 仅标记其观察预算到期（压力/依赖测试为 300 秒，静态预检为 1800 秒），子进程实际最终状态保留于 `processExitCode`；最终测量器分别记录真实退出码和 `budgetExceeded`。

## 验收命令

TEMP/TMP/TMPDIR 全在 `work/build-cache/p19-intfix3`，QA 仅 2340–2359；浏览器/服务均为测试自己的后台进程。沿用已装只读 Playwright/Chromium，无安装依赖或浏览器，无 AppData 用户数据、真实 GPU/ComfyUI/OCR/外网/付费模型请求，无启动/强杀/重启 MOMO。

| 独立命令 | 实际进程退出码 / 耗时 |
| --- | --- |
| `node scripts/test-enhance-visibility.mjs` | 0 / 71.958 秒 |
| `node scripts/test-enhance-seedvr-video.mjs` | 0 / 90.560 秒 |
| `node scripts/test-p16-integ-output.mjs` | 0 / 502.034 秒 |
| `node scripts/test-p13-integ-driver.mjs` | 0 / 55.299 秒 |
| `node scripts/test-p14-integ-runner.mjs` | 0 / 125.720 秒 |
| `node scripts/test-p18-integ-deps.mjs` | 0 / 153.680 秒 |
| `npx tsc --noEmit` | 0 / 57.412 秒 |
| `npm run build -- --configLoader runner --outDir work/build-cache/p19-intfix3/dist` | 0 / 118.651 秒 |
| `node scripts/run-p13-integ.mjs --bundle-check` | 0 / 4104.999 秒 |

P18 依赖测试覆盖 8 个采集探针、8 个真实入口和 8 个缓存边界，含 enhance-visibility。表内采用无本任务其它重操作时的复跑结果。

静态预检结果：550 passed、0 failed、182 unsupported、90 partial，共 732 个入口。unsupported/partial 按其原有定义记录，不当成业务测试通过；详细结果在 `bundle/bundle-check/summary.json.gz`。本轮未跑整套回归或真实硬件/网络/模型测试。由于修改了驱动，每项缓存都包含驱动 SHA，**合并后主仓下一次整套必然冷跑一次**；请同时按相同三条只读命令复测主仓真实 QA 文件规模。本工作区的三项修复不能代替主仓整套与原生场景验证。

## 证据与清理

`summary.json` 汇总文件哈希、断言/EOL 核对、前后耗时、预算和退出码；大 stdout 与完整对比输出用 gzip 保存，不丢原内容。浏览器阶段详见 `browser/`。验收结束后统一清理本轮 G 盘临时目录，保留 node_modules、只读夹具与共享依赖缓存。
