# P16-Q：回归提速、预检与缓存解释

仅在本工作区实施；读取了附带通用约定、项目回归规范和 P14 R3a～R3e 记录。未使用其他 Agent、外部编码服务或独立 Codex CLI；未修改产品代码、Rust、AGENTS.md，未提交或推送。既有 P16 改动、本地 Cargo 配置和提供的快照保留。

## 实现与文件

| 文件 | 本轮改动 |
| --- | --- |
| `scripts/run-p13-integ.mjs` | 默认全速 12/6；`--normal` 恢复 6/4，`--full` 保留兼容；预检、快档、只读缓存解释和对应估算 |
| `scripts/qa/deps-hook.mjs` | 依赖报告 v2；记录夹具读取、枚举、元数据、生成输出和 Node/CJS/esbuild/Vite 加载的夹具模块；保留 promisify.custom |
| `scripts/qa/cache-fingerprint.mjs` | 分项哈希、文件差异解释；大清单用 entriesRef 引用顶层 fingerprintEvidence，避免反复保存数万份夹具条目 |
| `scripts/qa/bundle-check.mjs` | 静态还原原构建参数、桩和生成入口；检查多次打包、辅助函数及字面量动态导入；按回归实际参数处理显式 argv 分支 |
| `scripts/qa/bundle-vite.mjs` | 沿用 Vite resolve/load/transform 桩和内存入口，链接模块导出、静态依赖与可发现的 Worker 入口，不启动服务器或浏览器 |
| `scripts/test-p14-integ-runner.mjs` | 原普通档场景显式传 `--normal`；原断言、阈值和分片数量保持不变 |
| `scripts/test-p16-integ-runner.mjs` | 全速默认、快档阈值/排除/冒烟、精确失效、输出排除、环境解释、存在性/模块夹具和越界缓存路径验收 |
| `scripts/test-p16-bundle-check.mjs` | 第二次打包、桩初始化、Vite 生成入口、多测试检出、参数分支、不执行测试本体、内存注入和恢复验收 |

其他交付均在本目录。policy 和 shard helper 无需修改，原分片合并分类保持不变。整套仍为 175 个逻辑项，全速展开 234 项；预检按脚本去重为 174 个文件（原生 PDF 项共享脚本）。新增合成测试单独运行，没有替换原回归项。

界面无变化：本次仅改 QA 命令行。入口、逐项状态、首条错误、覆盖限制及 JSON 报告由 CLI 提供，不涉及产品三主题界面或截图。

## 命令与快档

```powershell
$qa = Join-Path (Get-Location) 'work/build-cache/p16-q'
$env:TEMP=$qa; $env:TMP=$qa; $env:TMPDIR=$qa
$env:MOMO_QA_PORT='1724'; $env:MOMO_QA_PORT_END='1739'

node scripts/run-p13-integ.mjs --bundle-check
node scripts/run-p13-integ.mjs --estimate --quick
node scripts/run-p13-integ.mjs --quick --quick-seconds=60
node scripts/run-p13-integ.mjs --explain-cache
node scripts/run-p13-integ.mjs --estimate
node scripts/run-p13-integ.mjs --estimate --normal
```

缺省全速；显式 `MOMO_QA_SPEED=normal` 仍兼容。并发受核数和显式 jobs 参数约束，不增加跨进程降速或全局锁。本轮 HTTP 合成测试使用 1724 起的端口，避开 Node fetch 禁用的 1720/1723。

预检报告为 `$MOMO_QA_EVIDENCE/bundle-check/summary.json`。错误即时打印，每个脚本记录首条错误，不因一个失败停止其他脚本。不改各测试验证逻辑，不执行断言、计时、GPU、Cargo 或模型调用。

快档先预检完整清单，再运行历史耗时不超过 60 秒的离线测试及七项必跑冒烟；阈值可用 `--quick-seconds=N` 或 `MOMO_QA_QUICK_SECONDS` 调整。排除未知耗时、性能/计时/vspeed、GPU、原生/Cargo、真实环境、真实夹具重测试及分片矩阵，普通项的前置依赖也必须合格。固定路径资源保留原独占约束。

快档不改断言，冒烟每次必跑；预检发现错误退出 1，不继续快档。动态入口未覆盖会单独列出，不能声称完整打包通过。**快档仅用于中间迭代，提交前仍须完整回归。**

依据给定快照，快档预计 **578,252ms（9分38.252秒）**，已包含 180 秒预检预算和默认 tsc/build 预算；名单和调度分段见 [estimates.json](estimates.json)。本工作区没有跑快档整组产品测试，不能保证真实负载下必定低于 10 分钟。

## 零命中的根因与证据

已确认的根因是**全局夹具清单纳入别的测试和任务生成的输出、截图、日志、文档，并使用 size/mtimeMs 指纹**。默认每个测试都依赖整个 docs/qa 和 work/vector-quality，与实际读取无关。

快照共 33,762 个夹具条目：docs/qa 32,464、work/vector-quality 1,198、parts-fixtures 81、vector-samples 16、转矢量测试 3。例：`test-vector-structure-analysis.mjs` 保存于 `2026-11-08T15:20:05.587Z`，有 89 个源码依赖，用户列出的七个改动脚本均不在其中；保存之后、第三轮开始之前，清单内已有 **171 个文件变化**，包括 P15 截图和 P16 返工日志。这一分项本身就足以让该测试及同用默认夹具根的测试失效。

三份日志均无缓存命中。旧记录只有总哈希，无法唯一还原每轮是否同时存在其他变化；没有编造 environment/locations 的历史差异。代码确认 runId、端口、标签未进入行为环境哈希；locations 是有意参与的稳定输出路径。p13-vguard-snapshot-fixtures 已重定向到隔离 cache/out，现有证据没有指向它往固定夹具根写输出。详见 [snapshot-analysis.json](snapshot-analysis.json) 和 [分析脚本](analyze-snapshot.mjs)。

## 缓存修复与解释

完整采集成功后，默认夹具根仅纳入真实读取的内容、枚举目录和实际查询的元数据。先写出再读取的生成文件不作外部输入；先读后写的输入仍保留。Node/CJS 从夹具目录加载的代码和 esbuild/Vite 实际读取的夹具也记录，生产者产物继续走原 artifact 守门。

采集不完整仍回退全部 src、scripts 和原夹具清单；显式 fixtures 声明保留完整覆盖。报告升级到 v2，**旧缓存需要重建一次**。失败、超时、未执行不复用，原生分组、退出码及严格失败分类保持不变。

每条记录保存 files、directories、各 fixture 根、各 environment 键、locations、runner、policy、hook、辅助文件、shard 和生产者结果的分项哈希；环境仅存摘要。`--explain-cache` 共用实际缓存资格、日志、报告和产物检查，列出文件新增/删除/变化；旧记录如实显示缺少分项。生产者将执行时，消费者标明成功且产物不变的条件。解释不运行测试、不写缓存。

合成项目证明：修改一个辅助脚本，只重跑其使用者；改生成输出及无关结果不影响命中；真实输入内容、存在性、模块夹具、配置和环境变化仍失效。P14“显式 fixtures 改动必须失效”的断言保持通过。越界夹具缓存路径退回保守模式，没有读取工作区外文件。

## 分片与关键路径

全速原已配置 stage-cache 34、visual-scan 8、continuous-gradient-real 20 片；此前普通默认只用了 8/4/10。本轮默认启用已有细分，未改变用例或合并判定。

| 测试 | 普通 → 全速 | 普通最长片实测 | 全速每片均分工作量估值 |
| --- | --- | ---: | ---: |
| stage-cache | 8 → 34 | 1,194.406秒 | 143.162秒 |
| visual-scan | 4 → 8 | 441.106秒 | 196.672秒 |
| continuous-gradient-real | 10 → 20 | 265.576秒 | 68.407秒 |

stage-cache 已每片一个完整矩阵用例。快照没有每个用例的完整成本，不能证明最重全速片低于 10 分钟；均分不含重复基线准备和资源竞争，也不是最长片上限。最重旧组的每用例平均约 298.602 秒，只作估算参考。

同一调度器模拟：普通 **48分19.974秒** → 全速 **34分31.218秒**，估算减少约 28.6%。全速并行段约 19分30.821秒、末尾独占段约 13分48.722秒、前置构建约 1分11.675秒。详细假设在 estimates.json；未当作实测提速。

## 预检实测、限制与退出码

| 场景 | 打包阶段用时 | 退出码 | 结果 |
| --- | ---: | ---: | --- |
| 原基线 | 135.084秒 | 0 | 151 项有可检查入口，0 项失败；23 项未覆盖，11 项部分覆盖 |
| 内存注入桩缺导出 | 140.086秒 | 1 | 147 项有可检查入口，4 项失败；23 项未覆盖，11 项部分覆盖 |
| 移除注入后恢复 | 138.927秒 | 0 | 151 项有可检查入口，0 项失败；23 项未覆盖，11 项部分覆盖 |

故障在 partsTextLayout 的构建输入中加入 settingsStore.flattenCard 依赖，未写产品文件。四项受影响脚本全部返回编译错误：`test-parts-export.mjs`、`test-parts-recognition-runtime.mjs`、`test-parts-svg-text-runtime.mjs`、`test-parts-text-vector.mjs`。移除注入后均恢复。合成验收另证明同一测试第二次打包出错也会检出，且不运行测试本体或写出虚拟 Vite 入口。

三轮均在 180 秒打包预算内。完整清单见 [基线](bundle-baseline.json)、[故障](bundle-injected.json)、[恢复](bundle-restored.json)、[汇总](bundle-validation.json)；复现命令 `node docs/qa/p16/q/validate-bundles.mjs`，退出 0。计时为打包阶段，不含 createPlan 的读取/指纹准备。

| 其他验收命令 | 退出码 |
| --- | ---: |
| node scripts/test-p14-integ-runner.mjs | 0 |
| node scripts/test-p13-integ-driver.mjs | 0 |
| node scripts/test-p16-integ-runner.mjs | 0 |
| node scripts/test-p16-bundle-check.mjs | 0 |
| node docs/qa/p16/q/analyze-snapshot.mjs | 0 |
| run-p13-integ --explain-cache（只读旧快照） | 0 |
| run-p13-integ --estimate / --estimate --normal / --estimate --quick | 各 0 |
| 10 个脚本 node --check；git diff --check | 各 0 |

旧自测的失败/超时行是断言用的合成场景，整体退出 0。新增验收先复现了默认仍为 normal、以及夹具模块漏记的问题（退出 1），修复后均退出 0。原有断言及业务阈值未放宽。日志见本目录 *selftest.log；语法与 CRLF 核验见 [syntax.json](syntax.json)。

快档当前选择 127 项；未执行整组产品测试。下列入口无法完整预检，不能视为通过：

| 脚本 | 原因摘要 |
| --- | --- |
| `test-enhance-engines.mjs` | Vite 配置不能静态还原：构建参数没有初始化值 blankBytes |
| `test-p13-integ-driver.mjs` | 没有可静态重放的打包/Vite入口；部分仅为源码断言 |
| `test-parts-core-perf-runtime.mjs` | Vite 入口动态生成，不能静态还原 |
| `test-parts-cross-origin.mjs` | 构建参数依赖运行时资源：assets |
| `test-parts-description-stale.mjs` | 构建参数依赖运行时资源：baselineRules |
| `test-parts-nomask-fill.mjs` | Vite 入口动态生成，不能静态还原 |
| `test-parts-pixel-worker.mjs` | Vite 入口动态生成，不能静态还原 |
| `test-parts-recognition-model-runtime.mjs` | 生成入口参数还原失败：ENOENT: no such file or directory, open 'G:\Project\momo-wt\p16-q\work\build-cache\parts-fixtures\real-20261106\job.fixture.json' |
| `test-parts-undo-steps-runtime.mjs` | Vite 配置还原失败：ENOENT: no such file or directory, open 'G:\Project\momo-wt\p16-q\work\build-cache\parts-fixtures\real-20261106\job.fixture.json' |
| `test-run-flow-outcome.mjs` | 没有可静态重放的打包/Vite入口；部分仅为源码断言 |
| `test-run-task-coverage.mjs` | 没有可静态重放的打包/Vite入口；部分仅为源码断言 |
| `test-vector-color-merge.mjs` | 构建参数没有初始化值 name |
| `test-vector-rebuild-export-choice.mjs` | 构建参数还原失败：Cannot read properties of undefined (reading 'getText') |
| `test-vector-reference-projective-integration-ui.mjs` | 动态参数没有可用实参：delay |
| `test-vector-reference-projective-integration.mjs` | 构建参数还原失败：Cannot find module 'G:\Project\momo-wt\p16-q\work\agent-runs\20261027-vector-reference-production\t4b\integration\protocol.mjs' imported from G:\Project\momo-wt\p16-q\scripts\qa\bundle-check.mjs |
| `test-vector-reference-redraw-budget.mjs` | 没有可静态重放的打包/Vite入口；部分仅为源码断言 |
| `test-vector-reference-redraw-lifecycle.mjs` | 构建参数还原失败：Cannot find module 'G:\Project\momo-wt\p16-q\work\agent-runs\20261027-vector-closeout\reference-redraw\lifecycle\protocol.mjs' imported from G:\Project\momo-wt\p16-q\scripts\qa\bundle-check.mjs |
| `test-vector-reference-redraw.mjs` | 没有可静态重放的打包/Vite入口；部分仅为源码断言 |
| `test-vector-stacked-source.mjs` | 动态参数没有可用实参：tree |
| `test-vector-stage-ui.mjs` | 没有可静态重放的打包/Vite入口；部分仅为源码断言 |
| `test-vector-stage-view.mjs` | 没有可静态重放的打包/Vite入口；部分仅为源码断言 |
| `test-vector-structure-plan.mjs` | 没有可静态重放的打包/Vite入口；部分仅为源码断言 |
| `test-vector-structured-stage-cache-baseline.mjs` | 没有可静态重放的打包/Vite入口；部分仅为源码断言 |

部分覆盖的脚本：`test-p13-integration-runtime.mjs`、`test-parts-clean.mjs`、`test-parts-font-match-runtime.mjs`、`test-parts-merge-text.mjs`、`test-parts-ocr-auto-runtime.mjs`、`test-parts-ready-compat.mjs`、`test-parts-text-color-real.mjs`、`test-parts-text-quality-runtime.mjs`、`test-vector-compute-gpu.mjs`、`test-vector-hotspots.mjs`、`test-vector-stacked-source-ui.mjs`。逐个限制详见 bundle-restored.json；静态参数、缺少本机夹具或生成的历史模块不能凭预检补成真实验收。

## 建议的 AGENTS.md 修改

仅建议主仓合入，本轮未编辑 AGENTS.md：

- 回归默认全速 12/6，`--normal` 恢复 6/4，`--full` 保留兼容；不同任务继续使用独立 G 盘缓存和端口。
- 合并或跨模块改动后先 `--bundle-check`，阅读即时错误及未覆盖/部分覆盖清单；预检不替代业务断言。
- 迭代可用 `--quick`，默认历史阈值 60 秒，包含完整预检和七项链路冒烟；提交前保留完整回归门禁。
- 用 `--estimate --quick` / `--estimate` 查看当前档位及估算；未知耗时不默认选入快档。
- v2 采集区分真实夹具输入和生成输出；采集不全继续保守覆盖，显式 fixtures 保留。升级需重建一次缓存。
- 不命中先 `--explain-cache`。输出路径仍参与；标签、端口和随机采集会话不参与，不能把换标签当作零命中原因。
- stage-cache 全速已有 34 个完整用例分片，完整矩阵实际最长片及总墙钟继续由主仓验收。

## 未执行的范围

未跑整套产品回归、快档整组产品测试、真实夹具重矩阵、真实 GPU/ComfyUI、Cargo、收费模型或原生 MOMO。未启动、强杀或重启 MOMO，未访问 AppData、安装或修改依赖。提供的快照与夹具保留。所有新输出和临时文件均在本工作区 G 盘。

## Q2：CLI 标准输出收敛

本轮由 Codex 直接完成，没有使用子 Agent、外部编码服务或独立 Codex CLI。按“复现 → 输出投影 → 相关自测 → 清理”执行；仅改 QA 命令行，界面无变化。产品代码、既有四项自测的断言与阈值、16MiB 缓冲上限、依赖和 AGENTS.md 均未修改；未提交或推送。

### 改动与入口

- `scripts/run-p13-integ.mjs`：`--list`、`--dry-run`、`--inputs` 默认只输出计划摘要。保留路径、档位、并发、端口、分组、分片、依赖、调度审计及驱动自测使用的源码输入集合；夹具只给根路径和数量。逐项夹具清单、指纹证据、每项指纹分项及运行时夹具明细不进默认 stdout。
- 同上：`--explain-cache` 每个差异分项最多列 10 条路径，另有 `fileCount` 和 `omittedFiles`。`--verbose` 返回原有完整计划或完整缓存解释，不修改内部对象或缓存判定。
- 同上：`--estimate` 本来就只输出估算摘要，保持原样；`--bundle-check`/`--quick` 保持逐脚本状态与报告路径，首条错误限制为单行 800 字符。运行结束摘要中的旧证据变化最多列 10 条，并补总数 `oldEvidenceChangeCount`；完整报告仍保留全部变化和错误，失败分类与退出码不变。
- `scripts/test-p16-integ-output.mjs`：新增独立真实 CLI 合成回归；通过子进程运行实际驱动，不执行产品矩阵。`MOMO_QA_OUTPUT_RUNNER` 仅供这个自测指定 G 盘内的基线 runner 快照，正常缺省测试当前驱动。

`--list --verbose`、`--inputs --verbose`、`--dry-run --verbose` 和 `--explain-cache --verbose` 显式查看完整内容。默认输出的 `outputNote` 会提示省略内容和完整查看方法。`--bundle-check` 的完整数据始终在其打印的 `bundle-check/summary.json` 中。

### 合成复现与体积（UTF-8 字节）

临时项目先放 1,000 个文件，再扩到 80,000 个：`docs/qa/synthetic` 和 `work/build-cache/parts-fixtures/synthetic` 各 40,000 个。结果缓存单独放 `work/state`，保证两个夹具根全部进入指纹。预检显式选择 6 个合成脚本。旧 runner 取自本工作区的 `ed847d8`，在 G 盘临时快照运行；未倒改当前实现。

| 合成文件数 | 修复前 `--list` | 修复后 `--list` |
| ---: | ---: | ---: |
| 1,000 | 528,874 | 14,960 |
| 80,000 | 37,219,248 | 14,961 |

旧版输出随清单增长，原样 `spawnSync(..., {maxBuffer:16*1024*1024})` 返回 `status=null / ENOBUFS`；修复后同一缓冲读取退出 0。文件数扩大 80 倍时，默认输出仅增加 1 字节。`--list --verbose` 仍有 37,217,464 字节，且自测核对完整 80,000 条夹具数据，未通过删除内部输入掩盖体积。

| 其他入口 | 默认 stdout | 完整内容/结果 |
| --- | ---: | --- |
| `--estimate` | 两种文件数均 989 字节 | 不随证据数增加 |
| `--explain-cache` | 41,416 字节 | verbose 137,781,412 字节；逐项核对新增文件总数与 10 条样例 |
| 6 脚本 `--bundle-check` | 523 字节 | 6 通过，报告 1692 字节 |
| 50,006 字符编译错误 | 1,118 字节 | 原文完整落报告，CLI 仍退出 1（预期负例） |

本工作区真实完整计划仍为 **175 个逻辑项 / 234 个队列项**；`--list` 440,577 字节，`--estimate` 11,381 字节，`--estimate --quick` 8,613 字节，`--explain-cache` 103,687 字节，均退出 0。全速缺省及 12/6、normal/full 的既有断言通过；合成 CLI 为匹配任务的 1740–1749 端口池显式使用 full 档 10 槽。P14 的非联网排程断言保留至少 12 槽的模拟端口范围，实际 HTTP 只使用 1740 起的三槽；P16 原自测保留内部固定端口数字，无 HTTP 监听。

### 验收与证据

| 命令 | 退出码 |
| --- | ---: |
| `node scripts/test-p13-integ-driver.mjs` | 0 |
| `node scripts/test-p14-integ-runner.mjs` | 0 |
| `node scripts/test-p16-integ-runner.mjs` | 0 |
| `node scripts/test-p16-bundle-check.mjs` | 0 |
| `node scripts/test-p16-integ-output.mjs` | 0 |
| 两个改动脚本 `node --check`、CRLF 检查 | 各 0 |

四项既有自测原文件未改。其合成失败/超时行用于验证严格失败分类，不是产品回归失败。新增自测在基线以 ENOBUFS 退出 1，修复后含默认/verbose、两个 list 别名、缓存差异和长错误等全部断言退出 0。汇总：[q2-results.json](q2-results.json)；日志：[q2-selftests.log](q2-selftests.log)。完整 stdout 大对象仅在内存校验，没有作为大文件写进证据目录。

未跑整套产品回归、真实夹具重矩阵、GPU/ComfyUI、Cargo、收费模型或原生 GUI，未启动或重启 MOMO。`--list` 仍按原机制准备内部指纹；本次只保证标准输出紧凑，不宣称去掉扫描或指纹耗时。任务缓存、快照及合成夹具均在当前 G 盘工作区，node_modules 和起始 Cargo 本地配置未改。

清理限制：80,000 个合成输入及临时项目已由自测 finally 清理。归档证据后，尝试移除本轮 `work/build-cache/p16-q2`；此前已核验目标位于当前工作区、无链接点，包含 756 个文件、逻辑大小 8,073,364 字节。该清理命令被执行策略拦截，仅返回 `blocked by policy`，没有具体原因；已停止清理，没有换工具或命令绕过。因此该目录保留，需后续在允许的环境清理。node_modules 顶层原有 26 个条目，未操作其内容。
