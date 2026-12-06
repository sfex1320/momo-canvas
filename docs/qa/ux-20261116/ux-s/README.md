# ux-s · Agent 规划回执与宿主测试修复

三项回归均来自测试替身或 AST 片段与生产入口失配。本轮只修改 3 个测试脚本。原运行时对收到的四类无效计划都会保存原响应，再写 `invalid` 回执。修复后，冻结的本地 Comfy 计划仍能一次通过。单禁图片时的 `svgDraw` 和三个媒体类别均禁止时的 `psdExport` 均通过原有专项。

## 被拒计划的回执

对照使用用户提供的 `pre-ux-q/src/core/agentRuntime/` 六个文件。旧版回放在 esbuild 解析同名模块和读取 `runtime.ts` 的 AST 时选用这六份原样源码，其余输入共用本工作区。原始测试快照、冻结模板、计划内容、一次纠错预算和模拟运输保持一致。观测点使用夹具已有的持久化回调，逐次记录回执状态及是否到达运输端口。`calls` 指受控 JSON 回复的次数。参见[六份源码的 SHA-256](probes/pre-ux-q-sha256.json)、[回放脚本](probes/receipt-replay.mjs)、[旧版](probes/pre-ux-q.json)、[修复前](probes/original.json)和[修复后](probes/fixed.json)。

| 输入 | ux-q 前 | ux-q 后的旧测试夹具 | 修正夹具后 | 实际拒绝原因 |
| --- | --- | --- | --- | --- |
| `imageGen` | 2 次，2 条 `invalid` | 0 次，无回执 | 2 次，2 条 `invalid` | 本地执行范围禁止该生成种类 |
| `videoGen` | 2 次，2 条 `invalid` | 0 次，无回执 | 2 次，2 条 `invalid` | 同一生成种类门 |
| 原远程 `llmText` 样例，无上游 | 2 次，2 条 `invalid` | 0 次，无回执 | 2 次，2 条 `invalid` | 文本任务没有连接目标、素材或参考图 |
| 远程 `llmText` 接入已有 `brief` | 2 次，2 条 `invalid` | 0 次，无回执 | 2 次，2 条 `invalid` | 冻结的本地 Ollama 模型与 `remote::other` 不符 |
| 引用 `other` 的 Comfy 计划 | 2 次，2 条 `invalid` | 0 次，无回执 | 2 次，2 条 `invalid` | 计划引用了不存在的 ComfyUI 模板 |
| 合法本地 Comfy | 1 次，1 条 `accepted` | 0 次，无回执 | 1 次，1 条 `accepted` | 收到的结构化请求只列 `prompt`、`note`、`llmText`、`comfy` |
| 意图落盘后模板变化 | 0 次，1 条 `unsubmitted` | 0 次，无回执 | 0 次，1 条 `unsubmitted` | 提交前检测到本地模型、服务地址或模板变化 |

旧版 `runtime.ts` 第 610、618 行构造规划上下文，第 659 行内联生成结构化请求的 schema，第 662 行保存 `intent`，第 667 行调用运输端口，第 675 行保存 `received`。模型回复校验抛错时第 702 行保存 `invalid`。同一模型最多纠错一次。合法回复走第 711 行任务范围守卫，再于第 712 行写 `accepted`。两次无效回复各自经历 `intent → received → invalid`，两条原文都在对应回执中。

当前版把范围和 schema 提前放到规划循环的同一个块中。第 611 行构造 `scope`，第 622 行用它生成 `taskSchema`，第 623 行编制能力目录，第 664 行组装请求。第 667、672、680 行依次落盘意图、调用运输端口、保存原响应。无效回复在第 707 行记为 `invalid`，有效回复经第 716 行执行守卫后在第 717 行记为 `accepted`。schema 在请求中只向模型声明允许种类，回复仍经过本地校验。生产请求和执行守卫都使用 `agentGoalTaskScope`。[当前规划循环](../../../src/core/agentRuntime/runtime.ts#L611) · [schema](../../../src/core/agentRuntime/plan.ts#L62) · [执行守卫](../../../src/core/agentRuntime/goalPlan.ts#L29)

旧测试第 63 行只抽取 `planningDemand`、`sourceImageSizes`、`planningCapabilities`。抽到当前版的最后一项时引用了遗漏的 `taskSchema`，JavaScript 立即抛出 `ReferenceError: taskSchema is not defined`。四个拒绝样例、合法对照、模板迟变对照全部在进入规划循环前退出。现场原断言 `assert.rejects(f.go())` 接受了这个错误，然后 `.filter` 暴露回执字段缺失。修复从循环所在的块按生产顺序抽取这五项声明，将真实范围、schema 和派生目录函数提供给片段。断言核对拒绝原因、运输次数、两条 `invalid`、各自的拒绝原因与原响应种类。相邻迟变测试现在还验证实际写过一条 `unsubmitted`。纯判断和 schema 来自生产代码，网络、持久介质和执行仍用原隔离端口。[夹具声明](../../../scripts/test-agent-local-execution-scope.mjs#L63) · [拒绝断言](../../../scripts/test-agent-local-execution-scope.mjs#L77) · [模板变化断言](../../../scripts/test-agent-local-execution-scope.mjs#L100)

## 排版宿主的六个失败

旧 `goalSupervisorHost.ts` 第 284 行先拼接原话与补答，再调用旧 `goalPlan.ts` 第 29 行的 `agentGoalProhibitedKinds`，接着才会执行工具并检查写回。旧替身把此函数设为空集合。当前宿主第 276 行改调 `goalMediaScope.ts` 的 `agentGoalRunProhibitedKinds(run)`，其余执行顺序相同。测试把未登记的新导出送进默认抛错桩，六个用例都在宿主提交前终止。`goalMediaScope` 读取参数和静态能力定义。测试现在加载真实模块，并移除旧空集合桩，保留默认拒绝的宿主执行边界。[宿主](../../../src/core/agentRuntime/goalSupervisorHost.ts#L273) · [媒体禁令](../../../src/core/agentRuntime/goalMediaScope.ts#L23) · [测试改动](../../../scripts/test-agent-arrange-precondition.mjs#L26)

| 用例 | 修正后实际命中 |
| --- | --- |
| 新 signal 使用旧句柄 | `blocked`，写入未发生 |
| `apply-throw`，提交边界抛错 | 「工具写入结果需核对」，宿主提交 1 次 |
| `after-write`，写后响应失败 | 「工具写入结果需核对」，宿主提交 1 次 |
| `after-identity`，提交后对话身份变化 | 「原目标、画布、对话或用户暂停状态变化」，宿主提交 1 次 |
| `after-node`，提交后节点变化 | 「工具写入结果需核对」，宿主提交 1 次 |
| 历史夹具的最后一次 apply 使用旧句柄 | `blocked`，原 `unknown` 回执保留 |

四条正则与提交次数断言均按原样通过。真实 `executeCapability` 在当前宿主第 292 行，紧接着第 293 行复核归属，第 296–297 行分别映射前置条件和写后错误。[原断言](../../../scripts/test-agent-arrange-precondition.mjs#L122) · [修复前日志](host-mocks/red/test-agent-arrange-precondition/run.log) · [修复后日志](host-mocks/green/test-agent-arrange-precondition/run.log)

## 已放弃决定与自动纠错

旧 `goalSupervisor.ts` 第 102、117 行直接将派生目录放入 observation。当前第 103 行先按 run 计算范围，第 118 行用该范围投影真实派生目录。旧测试已得到两条 `invalid` 和 `stopped`，随后在断言 `consecutiveInvalidCount` 时才调用 `agentGoalObservation`，命中遗漏的 `agentGoalTaskScope` 执行边界桩。[当前观察入口](../../../src/core/agentRuntime/goalSupervisor.ts#L103) · [原用例](../../../scripts/test-agent-goal-decision-abandon.mjs#L127)

测试现在加载真实的 `goalTaskScope`、`goalMediaScope`、`derivedTask` 和派生能力表。`localExecutionScope.ts` 静态引入了 Comfy、设置与资产 store 以及资产文件服务。这里沿用 `isolateLocalGoalTemplates` 隔离该宿主。普通目标沿用生产的允许语义，意外传入本地目标或尝试核对模板证明都会抛错。带真实冻结模板的分支由上面的本地执行范围测试覆盖。修复后，两次无效决定、连续计数 2、再次进入总控仍只调用 2 次，全部通过。[真实模块白名单](../../../scripts/test-agent-goal-decision-abandon.mjs#L40) · [普通目标宿主](../../../scripts/qa/agent-test-support.mjs#L185) · [静态依赖核查](host-mocks/scope-dependencies.json) · [修复前](host-mocks/red/test-agent-goal-decision-abandon/run.log) · [修复后](host-mocks/green/test-agent-goal-decision-abandon/run.log)

## ux-q 的历史夹具

ux-q 的 118 个定向脚本中，78 个全部通过，36 个在第一份历史输入处退出，另有 4 个先完成部分断言再遇到缺件。这里的三项均属于前述 **36 个**，当时已选中并执行命令，进程均因 `ENOENT` 返回 1，业务用例尚未运行。本轮工作区也缺这四个默认路径。用主仓的历史 QA 输入逐文件比对 SHA-256，离线镜像只路由指定的文件读取。原命令现可运行。主仓历史输入的相对路径和哈希见[镜像清单](fixtures/manifest.json)，当时结果见[ux-q 逐项记录](../ux-q/README.md#验收)。

| 入口 | 首个缺件和其他必需输入（相对工作区） | ux-q 退出码 | 本轮退出码 |
| --- | --- | ---: | ---: |
| `test-agent-arrange-precondition.mjs:18` | `work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run6-arrange.json` | 1 | 0 |
| `test-agent-goal-decision-abandon.mjs:22` | `work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run8-decision-cancel.json` | 1 | 0 |
| `test-agent-local-execution-scope.mjs:15` | `work/agent-runs/20261028-backlog-completion/m1/native/inspect-m1.mjs`，第 18 行还需要 `work/build-cache/agent-native-fixtures/comfy-templates.json` | 1 | 0 |

## 逐文件改动

| 文件 | 改动 |
| --- | --- |
| `scripts/test-agent-local-execution-scope.mjs` | 补齐生产 AST 片段和实际依赖，给远程文本计划接上已有 prompt，验证真实拒因及每次回执，并收紧模板迟变断言。 |
| `scripts/test-agent-arrange-precondition.mjs` | 将只读媒体范围判断接到真实模块，移除旧名的空集合替身。 |
| `scripts/test-agent-goal-decision-abandon.mjs` | 让总控观察执行真实任务范围和派生目录，对本地模板依赖复用已有限定宿主。 |

本次变更均为测试。旧画布、旧运行账本及界面沿用原有产品行为。三项专项均使用离线输入，未调用真实模型。测试证据位于本目录。

## 专项验证

命令在 `G:/Project/momo-wt/ux-m` 执行。`TEMP`、`TMP`、`TMPDIR` 均显式指向工作区内 `work/build-cache/ux-s/tmp`，QA 端口为 2600–2629。需要历史夹具时使用 `NODE_OPTIONS=--require=G:/Project/momo-wt/ux-m/work/build-cache/ux-s/fixtures/mirror.cjs`。Vite 生产构建供扫描中五个依赖 `dist` 的入口复用。

| 命令 | 退出码 | 实测 |
| --- | ---: | --- |
| `node scripts/test-agent-arrange-precondition.mjs` | 1 → **0** | 27 过、6 败 → 33 过，网络 0。[日志](host-mocks/green/test-agent-arrange-precondition/run.log) |
| `node scripts/test-agent-goal-decision-abandon.mjs` | 1 → **0** | 21 过、1 败 → 22 过，网络 0。[日志](host-mocks/green/test-agent-goal-decision-abandon/run.log) |
| `node scripts/test-agent-local-execution-scope.mjs` | 1 → **0** | 25 过、1 败 → 26 过，模型和网络调用均为 0。[修复前](logs/local-original.log) · [修复后](logs/local-final.log) |
| `node work/build-cache/ux-s/probes/receipt-replay.mjs pre-ux-q` | 0 | 旧代码回放。[日志](logs/probe-pre-ux-q-complete.log) |
| `node work/build-cache/ux-s/probes/receipt-replay.mjs original` | 1 | 当前产品＋修复前夹具，原断言复现失败。[日志](logs/probe-original-complete.log) |
| `node work/build-cache/ux-s/probes/receipt-replay.mjs fixed` | 0 | 当前产品＋修复后夹具。[日志](logs/probe-fixed-complete.log) |
| `node scripts/test-agent-goal-w16f.mjs` | 0 | 1,135 项范围与角色断言通过，网络 0。[日志](logs/test-agent-goal-w16f.log) |
| `node scripts/test-agent-goal-catalog-scope.mjs` | 0 | 396 项通过，核对 2 份原生请求摘录与 63 个模板。[日志](logs/test-agent-goal-catalog-scope.log) |
| `node scripts/test-capability-meta.mjs` | 0 | 63 项通过。[日志](logs/test-capability-meta.log) |
| `node scripts/test-run-task-coverage.mjs` | 0 | 2,231 个异步入口、284 个长任务标记或账本、43 个 `beginTask` 归属通过。[日志](logs/test-run-task-coverage.log) |
| `npx tsc --noEmit` | 0 | Windows 通过 `npx.cmd` 启动，类型检查通过。[日志](logs/tsc.log) |
| `node node_modules/vite/bin/vite.js build --config scripts/qa/p18-integ-build.config.mjs --configLoader runner --outDir work/build-cache/ux-s/dist` | 0 | 生成本轮产物与源码归属报告。[日志](logs/build.log) |
| `node scripts/test-p18-w4-bundle.mjs` | 0 | 主包 1,924,672 字节，限额 2,000,000，余量 75,328 字节。[日志](logs/bundle.log) · [产物清单](production-bundle.json) |
| `git diff --check -- scripts/test-agent-arrange-precondition.mjs scripts/test-agent-goal-decision-abandon.mjs scripts/test-agent-local-execution-scope.mjs` | 0 | 三个变更文件的 Git 空白检查通过。 |
| `node work/build-cache/ux-s/probes/check-evidence.mjs` | 0 | 逐条检查命令、603 次执行的日志、报告链接及七组旧新规划回放。 |

## 同类测试扫描

共检查 869 个 `scripts/test-*.mjs`、16 个 `src/**/*.test.ts` 入口与 1 个回归清单登记的历史生成入口，结合 11 月 18 日该轮回归的实际 esbuild 输入、AST 源码读取、辅助脚本、嵌套用例和页面导入去重。下表逐项列出 511 条命令，各项末次验收退出码均为 0。942 是上一轮完整回归的执行项数，含拆分执行的用例。本次运行下表选出的命令。[扫描依据](scan/inventory.json) · [扫描方法](scan/method.md) · [逐项分类](scan/scope.json) · [逐次退出码和日志](verification.json)

四处边界报错命中 `test-agent-arrange-precondition.mjs`、`test-agent-derived-sections.mjs`、`test-agent-goal-decision-abandon.mjs`、`test-agent-goal-read-receipt.mjs`。分类以每条命令的主要依据计数，共 469 个提供实际打包输入、2 个将源码读入内存后打包、5 个经 esbuild.transform 转译、8 个直接抽取代码或检查 AST、21 个由无头 Vite 页面显式引入运行时。另含 5 个原生 ESM 对照和 1 个提示词对照。ux-q 的 118 个定向脚本有 117 个进入此表，余下的主包门已在上节单独执行。

独立历史脚本 `node scripts/qa/agent-video-metadata.mjs` 也抽取 `agentRuntime/bridge.ts`。**未执行**（无进程退出码）。历史回执所在的 `work/agent-runs/20261018-v2-open-source/director-checkpoint-actual/result.json` 以及第二段视频均有哈希相符的 QA 副本。第一段 `%APPDATA%/site.jinpengi.momo/assets/1792192858656_advkbY.mp4` 缺少可在工作区回放的 QA 副本，所需 SHA-256 为 `d969b8c790860aafc3bf483e289a0ac4a3852874b466942a7a8cc6eebb011de6`。检索的 5,905 份 QA 媒体中仅找到两份同尺寸的损坏反例。只读回放保留了这项限制。`scripts/qa/p19-intfix4-derived-fixture.mjs` 是重写版本库夹具的生成器。[历史输入核对](fixtures/video-search.json)

**完整命令与分项补验。** 506 个入口最终按完整用例范围退出 0。另 5 个保留了首轮结果，并用脚本内建的选项复验失败子项。下表逐次列出实际参数与退出码，机器清单保存逐次日志。[分轮子项记录](other-runs/aggregates.json)

| 聚合入口 | 初次全量 | 随后复验 | 最终覆盖 |
| --- | --- | --- | --- |
| `test-canvas-subscription-regressions` | 88 过、1 败、3 项由脚本内建规则标记未执行，退出 1 | 独占端口，`--retry-failures`，退出 0 | 聚合账本 89 过、0 败、3 项未执行。`test-agent-design-delivery-lifecycle`、`test-agent-goal-decision-abandon`、`test-agent-run-feed-delivery-view` 均另以完整命令退出 0。 |
| `test-p13-perf-suite` | 11/15，退出 1 | 指定首轮失败的 4 项，3/4，退出 1。补齐最后一项真实资源后单项 1/1，退出 0 | 原 15 项均有通过记录。 |
| `test-parts-p6b-suite` | 6/8，退出 1 | 补验 `detect` 后累计 7/8，聚合退出 1。补验 `screenshot` 后累计 8/8，退出 0 | 8/8。 |
| `test-parts-p6c-suite` | 两次完整命令均 10/11，退出 1 | 定向 `poster-psd`，1/1，退出 0 | 原 11 项均有通过记录。 |
| `test-parts-selection-regressions` | 5/6，退出 1 | 定向 `parts-box-lock`，退出 0 | 合并账本 6/6。 |

初跑暴露的历史输入、旧脚本写死的缓存位置与嵌套浏览器端口均保留在逐次日志中。本轮从缺省位置读取的 165 个历史输入均通过 SHA-256 和大小核验。41 个会重设子进程临时目录的 Agent 脚本用固定三项临时变量的环境补验，均退出 0。主线程计时门最后通过原入口独立执行，最长等待 173 ms（上限 200），单图接收 146.9 ms（上限 300）。[历史夹具复核](fixtures/verified-mirror.json) · [旧轮漏测证据](fixtures/ux-q-history.json) · [主线程实测](scan/single-timing-final/evidence/main-thread-after.json) · [Agent 组完整历史](scan/agent-results.json) · [其他入口完整历史](other-runs/results.json)

本轮还逐个执行了 `node --check scripts/test-agent-arrange-precondition.mjs`、`node --check scripts/test-agent-goal-decision-abandon.mjs` 和 `node --check scripts/test-agent-local-execution-scope.mjs`，退出码均为 0。将旧版与修复后七组输入按模拟请求次数、持久化状态轨迹和原始拒因比对，逐组一致。

临时测试视图中五个目录联接的 `Remove-Item` 清理被自动执行审批拒绝，返回 `blocked by policy`。五个联接保留在 `scan/phase-d/test-agent-multi-preset/project-view/`，该项目视图已排除在其余清理范围外。[路径与处置记录](scan/cleanup.md)

另对 70 个已经按绝对路径及重解析点核过范围的构建和缓存目录执行清理，自动审批同样在启动进程前返回 `blocked by policy`，没有进程退出码。只读复核确认共 974,561,196 字节仍保留，释放量为 0。历史夹具与证据另行保留。[候选目录](probes/cache-inventory.json) · [清理结果](probes/cache-cleanup-status.json)

| 验证命令 | 纳入依据 | 退出码（依次） | 证据 |
| --- | --- | --- | --- |
| `node scripts/test-agent-action-parse-trailing.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-b/logs/test-agent-action-parse-trailing.mjs.log) |
| `node scripts/test-agent-action-validation-feedback.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-b/logs/test-agent-action-validation-feedback.mjs.log) |
| `node scripts/test-agent-agui.mjs` | 原生 Node ESM 对照 | 0 | [末次日志](scan/phase-c/logs/test-agent-agui.mjs.log) |
| `node scripts/test-agent-append-landing-consistency.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-append-landing-consistency.mjs.log) |
| `node scripts/test-agent-append-landing-ready-entry.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-append-landing-ready-entry.mjs.log) |
| `node scripts/test-agent-arrange-precondition.mjs` | 实测 esbuild 打包输入，含边界拒绝桩 | 1 → 0 | [末次日志](host-mocks/green/test-agent-arrange-precondition/run.log) · [1](host-mocks/red/test-agent-arrange-precondition/run.log) |
| `node scripts/test-agent-asset-handle-recovery.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-asset-handle-recovery.mjs.log) |
| `node scripts/test-agent-bible-current-source-contract.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-bible-current-source-contract.mjs.log) |
| `node scripts/test-agent-board-subscription.mjs` | esbuild.transform 编译运行时源码或片段 | 0 | [末次日志](scan/phase-c/logs/test-agent-board-subscription.mjs.log) |
| `node scripts/test-agent-call-limit-raise.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-b/logs/test-agent-call-limit-raise.mjs.log) |
| `node scripts/test-agent-canvas-clean-ui.mjs` | 无头 Vite 页面显式引入 Agent 运行时 | 0 → 0 | [末次日志](scan/retry-childtmp/logs/test-agent-canvas-clean-ui.mjs.log) · [1](scan/phase-b/logs/test-agent-canvas-clean-ui.mjs.log) |
| `node scripts/test-agent-canvas-clean.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-canvas-clean.mjs.log) |
| `node scripts/test-agent-canvas-commands.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-canvas-commands.mjs.log) |
| `node scripts/test-agent-canvas-events.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-canvas-events.mjs.log) |
| `node scripts/test-agent-canvas-layout.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-canvas-layout.mjs.log) |
| `node scripts/test-agent-canvas-media-commands.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-canvas-media-commands.mjs.log) |
| `node scripts/test-agent-canvas-run-commands.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-canvas-run-commands.mjs.log) |
| `node scripts/test-agent-capability-coverage.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-capability-coverage.mjs.log) |
| `node scripts/test-agent-capability-prompt-demand.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-capability-prompt-demand.mjs.log) |
| `node scripts/test-agent-codex-receipts.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-codex-receipts.mjs.log) |
| `node scripts/test-agent-cold-storage-orphans.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-cold-storage-orphans.mjs.log) |
| `node scripts/test-agent-cold-storage.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-cold-storage.mjs.log) |
| `node scripts/test-agent-comfy-availability-guard.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-comfy-availability-guard.mjs.log) |
| `node scripts/test-agent-comfy-mapped-batch-store.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-comfy-mapped-batch-store.mjs.log) |
| `node scripts/test-agent-comfy-mapped-batch.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-comfy-mapped-batch.mjs.log) |
| `node scripts/test-agent-comfy-mapped-input.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-comfy-mapped-input.mjs.log) |
| `node scripts/test-agent-comfy-mapped-store.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-comfy-mapped-store.mjs.log) |
| `node scripts/test-agent-comfy-ordered-input.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-comfy-ordered-input.mjs.log) |
| `node scripts/test-agent-comfy-pair-batch.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-comfy-pair-batch.mjs.log) |
| `node scripts/test-agent-comfy-parameters.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-comfy-parameters.mjs.log) |
| `node scripts/test-agent-comfy-policy-confirm.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-d/logs/test-agent-comfy-policy-confirm.mjs.log) |
| `node scripts/test-agent-comfy-recovery.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-comfy-recovery.mjs.log) |
| `node scripts/test-agent-consistency-prompts.mjs` | 系统提示词文本对照 | 0 | [末次日志](scan/phase-c/logs/test-agent-consistency-prompts.mjs.log) |
| `node scripts/test-agent-consumer-image-maps.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-consumer-image-maps.mjs.log) |
| `node scripts/test-agent-content-contracts.mjs` | 实测 esbuild 打包输入 | 1 → 0 | [末次日志](scan/retry-fixtures/logs/test-agent-content-contracts.mjs.log) · [1](scan/phase-a/logs/test-agent-content-contracts.mjs.log) |
| `node scripts/test-agent-content-persistence.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-content-persistence.mjs.log) |
| `node scripts/test-agent-content-scheduler.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-content-scheduler.mjs.log) |
| `node scripts/test-agent-conversation-adopt-current.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-conversation-adopt-current.mjs.log) |
| `node scripts/test-agent-conversation-asset-input.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-b/logs/test-agent-conversation-asset-input.mjs.log) |
| `node scripts/test-agent-conversation-attachments.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-conversation-attachments.mjs.log) |
| `node scripts/test-agent-conversation-decision-scope.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-conversation-decision-scope.mjs.log) |
| `node scripts/test-agent-conversation-design.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-conversation-design.mjs.log) |
| `node scripts/test-agent-conversation-diagnostics.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-conversation-diagnostics.mjs.log) |
| `node scripts/test-agent-conversation-film-post.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-conversation-film-post.mjs.log) |
| `node scripts/test-agent-conversation-group-recovery.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-conversation-group-recovery.mjs.log) |
| `node scripts/test-agent-conversation-group-tools.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-conversation-group-tools.mjs.log) |
| `node scripts/test-agent-conversation-image-count.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-conversation-image-count.mjs.log) |
| `node scripts/test-agent-conversation-journal.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-conversation-journal.mjs.log) |
| `node scripts/test-agent-conversation-manual-media.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-conversation-manual-media.mjs.log) |
| `node scripts/test-agent-conversation-media-recovery.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-d/logs/test-agent-conversation-media-recovery.mjs.log) |
| `node scripts/test-agent-conversation-media-tools.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-conversation-media-tools.mjs.log) |
| `node scripts/test-agent-conversation-mutation-receipts.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-conversation-mutation-receipts.mjs.log) |
| `node scripts/test-agent-conversation-parameter-tools.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-conversation-parameter-tools.mjs.log) |
| `node scripts/test-agent-conversation-policy-context.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-conversation-policy-context.mjs.log) |
| `node scripts/test-agent-conversation-read-revalidation.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-conversation-read-revalidation.mjs.log) |
| `node scripts/test-agent-conversation-review-resume.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-conversation-review-resume.mjs.log) |
| `node scripts/test-agent-conversation-runtime.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-conversation-runtime.mjs.log) |
| `node scripts/test-agent-conversation-ui.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-conversation-ui.mjs.log) |
| `node scripts/test-agent-cost-limit-browser.mjs` | 无头 Vite 页面显式引入 Agent 运行时 | 0 | [末次日志](scan/phase-b/logs/test-agent-cost-limit-browser.mjs.log) |
| `node scripts/test-agent-cost-limit-raise.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-cost-limit-raise.mjs.log) |
| `node scripts/test-agent-creative-scope.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-creative-scope.mjs.log) |
| `node scripts/test-agent-ctx-capabilities.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-ctx-capabilities.mjs.log) |
| `node scripts/test-agent-ctx-enhance-requirement.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-ctx-enhance-requirement.mjs.log) |
| `node scripts/test-agent-ctx-planning-entry.mjs` | 无头 Vite 页面显式引入 Agent 运行时 | 0 | [末次日志](scan/phase-b/logs/test-agent-ctx-planning-entry.mjs.log) |
| `node scripts/test-agent-ctx-read-tool.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-ctx-read-tool.mjs.log) |
| `node scripts/test-agent-ctx-replay.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-ctx-replay.mjs.log) |
| `node scripts/test-agent-ctx-source-dimensions.mjs` | 实测 esbuild 打包输入 | 0 → 0 | [末次日志](scan/retry-childtmp/logs/test-agent-ctx-source-dimensions.mjs.log) · [1](scan/phase-b/logs/test-agent-ctx-source-dimensions.mjs.log) |
| `node scripts/test-agent-definite-rejection.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-definite-rejection.mjs.log) |
| `node scripts/test-agent-derived-availability.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-derived-availability.mjs.log) |
| `node scripts/test-agent-derived-caption.mjs` | 实测 esbuild 打包输入 | 0 → 0 | [末次日志](scan/retry-childtmp/logs/test-agent-derived-caption.mjs.log) · [1](scan/phase-b/logs/test-agent-derived-caption.mjs.log) |
| `node scripts/test-agent-derived-cutout.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-derived-cutout.mjs.log) |
| `node scripts/test-agent-derived-evidence.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-derived-evidence.mjs.log) |
| `node scripts/test-agent-derived-geometry.mjs` | 实测 esbuild 打包输入 | 0 → 0 | [末次日志](scan/retry-childtmp/logs/test-agent-derived-geometry.mjs.log) · [1](scan/phase-b/logs/test-agent-derived-geometry.mjs.log) |
| `node scripts/test-agent-derived-goalrun-enhance.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-derived-goalrun-enhance.mjs.log) |
| `node scripts/test-agent-derived-grid-context.mjs` | 实测 esbuild 打包输入 | 0 → 0 | [末次日志](scan/retry-childtmp/logs/test-agent-derived-grid-context.mjs.log) · [1](scan/phase-a/logs/test-agent-derived-grid-context.mjs.log) |
| `node scripts/test-agent-derived-hybrid.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-derived-hybrid.mjs.log) |
| `node scripts/test-agent-derived-local-chain-cutout-hybrid.mjs` | 实测 esbuild 打包输入 | 0 → 0 | [末次日志](scan/retry-childtmp/logs/test-agent-derived-local-chain-cutout-hybrid.mjs.log) · [1](scan/phase-a/logs/test-agent-derived-local-chain-cutout-hybrid.mjs.log) |
| `node scripts/test-agent-derived-local-chain-video.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-derived-local-chain-video.mjs.log) |
| `node scripts/test-agent-derived-local-chain.mjs` | 实测 esbuild 打包输入 | 0 → 0 | [末次日志](scan/retry-childtmp/logs/test-agent-derived-local-chain.mjs.log) · [1](scan/phase-b/logs/test-agent-derived-local-chain.mjs.log) |
| `node scripts/test-agent-derived-manual-media.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-derived-manual-media.mjs.log) |
| `node scripts/test-agent-derived-media.mjs` | 实测 esbuild 打包输入 | 1 → 0 → 0 | [末次日志](scan/retry-childtmp/logs/test-agent-derived-media.mjs.log) · [1](scan/phase-a/logs/test-agent-derived-media.mjs.log)、[2](scan/retry-locations/logs/test-agent-derived-media.mjs.log) |
| `node scripts/test-agent-derived-models.mjs` | 实测 esbuild 打包输入 | 0 → 0 | [末次日志](scan/retry-childtmp/logs/test-agent-derived-models.mjs.log) · [1](scan/phase-a/logs/test-agent-derived-models.mjs.log) |
| `node scripts/test-agent-derived-output-host.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-derived-output-host.mjs.log) |
| `node scripts/test-agent-derived-output-signature.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-derived-output-signature.mjs.log) |
| `node scripts/test-agent-derived-plan.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-derived-plan.mjs.log) |
| `node scripts/test-agent-derived-recovery.mjs` | 实测 esbuild 打包输入 | 0 → 0 | [末次日志](scan/retry-childtmp/logs/test-agent-derived-recovery.mjs.log) · [1](scan/phase-a/logs/test-agent-derived-recovery.mjs.log) |
| `node scripts/test-agent-derived-registry.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-derived-registry.mjs.log) |
| `node scripts/test-agent-derived-runner.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-derived-runner.mjs.log) |
| `node scripts/test-agent-derived-sections.mjs` | 实测 esbuild 打包输入，含边界拒绝桩 | 0 | [末次日志](scan/phase-a/logs/test-agent-derived-sections.mjs.log) |
| `node scripts/test-agent-derived-ui.mjs` | 无头 Vite 页面显式引入 Agent 运行时 | 0 → 0 | [末次日志](scan/retry-childtmp/logs/test-agent-derived-ui.mjs.log) · [1](scan/phase-c/logs/test-agent-derived-ui.mjs.log) |
| `node scripts/test-agent-derived-video.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-derived-video.mjs.log) |
| `node scripts/test-agent-derived-write-guards.mjs` | 实测 esbuild 打包输入 | 1 → 0 | [末次日志](scan/retry-locations/logs/test-agent-derived-write-guards.mjs.log) · [1](scan/phase-a/logs/test-agent-derived-write-guards.mjs.log) |
| `node scripts/test-agent-design-context-dataurl.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-design-context-dataurl.mjs.log) |
| `node scripts/test-agent-design-delivery-lifecycle.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-design-delivery-lifecycle.mjs.log) |
| `node scripts/test-agent-design-validation-rules.mjs` | 将真实模块源码作为内存 esbuild 入口 | 0 | [末次日志](scan/phase-c/logs/test-agent-design-validation-rules.mjs.log) |
| `node scripts/test-agent-design-variant-rework.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-design-variant-rework.mjs.log) |
| `node scripts/test-agent-director-bridge.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-director-bridge.mjs.log) |
| `node scripts/test-agent-director-review-quality.mjs` | 原生 Node ESM 对照 | 0 | [末次日志](scan/phase-c/logs/test-agent-director-review-quality.mjs.log) |
| `node scripts/test-agent-event-language.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-event-language.mjs.log) |
| `node scripts/test-agent-events.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-events.mjs.log) |
| `node scripts/test-agent-execution-local-scope.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-d/logs/test-agent-execution-local-scope.mjs.log) |
| `node scripts/test-agent-explanation-contract.mjs` | 实测 esbuild 打包输入 | 1 → 0 | [末次日志](scan/retry-fixtures/logs/test-agent-explanation-contract.mjs.log) · [1](scan/phase-a/logs/test-agent-explanation-contract.mjs.log) |
| `node scripts/test-agent-explanation-review-schema-integration.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-explanation-review-schema-integration.mjs.log) |
| `node scripts/test-agent-explanation-review-schema.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-explanation-review-schema.mjs.log) |
| `node scripts/test-agent-explanation-review-scope.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-explanation-review-scope.mjs.log) |
| `node scripts/test-agent-feed-codex-recovery.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-feed-codex-recovery.mjs.log) |
| `node scripts/test-agent-feed-cost-consent.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-feed-cost-consent.mjs.log) |
| `node scripts/test-agent-feed-known-preflight.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-feed-known-preflight.mjs.log) |
| `node scripts/test-agent-feed-stop-during-continue.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-feed-stop-during-continue.mjs.log) |
| `node scripts/test-agent-field-length-repair-source.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-field-length-repair-source.mjs.log) |
| `node scripts/test-agent-field-length-schema.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-d/logs/test-agent-field-length-schema.mjs.log) |
| `node scripts/test-agent-film-post-audio-confirmation.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-film-post-audio-confirmation.mjs.log) |
| `node scripts/test-agent-fingerprint-cache.mjs` | esbuild.transform 编译运行时源码或片段 | 0 | [末次日志](scan/phase-c/logs/test-agent-fingerprint-cache.mjs.log) |
| `node scripts/test-agent-foreign-group-adoption.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-foreign-group-adoption.mjs.log) |
| `node scripts/test-agent-foreign-group-scope.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-foreign-group-scope.mjs.log) |
| `node scripts/test-agent-foreign-media-owner.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-foreign-media-owner.mjs.log) |
| `node scripts/test-agent-generic-text-body.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-generic-text-body.mjs.log) |
| `node scripts/test-agent-goal-answer-scope.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-goal-answer-scope.mjs.log) |
| `node scripts/test-agent-goal-append-scope.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-goal-append-scope.mjs.log) |
| `node scripts/test-agent-goal-asset-handle-observation.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-goal-asset-handle-observation.mjs.log) |
| `node scripts/test-agent-goal-board-criteria.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-goal-board-criteria.mjs.log) |
| `node scripts/test-agent-goal-catalog-scope.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](logs/test-agent-goal-catalog-scope.log) |
| `node scripts/test-agent-goal-complete-race.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-goal-complete-race.mjs.log) |
| `node scripts/test-agent-goal-context-budget.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-goal-context-budget.mjs.log) |
| `node scripts/test-agent-goal-context-continuation.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-goal-context-continuation.mjs.log) |
| `node scripts/test-agent-goal-context-resume.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-goal-context-resume.mjs.log) |
| `node scripts/test-agent-goal-context-size.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-goal-context-size.mjs.log) |
| `node scripts/test-agent-goal-correction-segment.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-goal-correction-segment.mjs.log) |
| `node scripts/test-agent-goal-decision-abandon.mjs` | 实测 esbuild 打包输入，含边界拒绝桩 | 1 → 0 | [末次日志](host-mocks/green/test-agent-goal-decision-abandon/run.log) · [1](host-mocks/red/test-agent-goal-decision-abandon/run.log) |
| `node scripts/test-agent-goal-decision-correction.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-goal-decision-correction.mjs.log) |
| `node scripts/test-agent-goal-decision-schema.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-goal-decision-schema.mjs.log) |
| `node scripts/test-agent-goal-delivery-finalization.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-goal-delivery-finalization.mjs.log) |
| `node scripts/test-agent-goal-delivery.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-goal-delivery.mjs.log) |
| `node scripts/test-agent-goal-evidence-facts.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-goal-evidence-facts.mjs.log) |
| `node scripts/test-agent-goal-evidence-guard-diag.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-goal-evidence-guard-diag.mjs.log) |
| `node scripts/test-agent-goal-integration.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-goal-integration.mjs.log) |
| `node scripts/test-agent-goal-known-decision-recovery.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-goal-known-decision-recovery.mjs.log) |
| `node scripts/test-agent-goal-known-stop-resume.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-goal-known-stop-resume.mjs.log) |
| `node scripts/test-agent-goal-layout-coverage.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-goal-layout-coverage.mjs.log) |
| `node scripts/test-agent-goal-layout-source-scope.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-goal-layout-source-scope.mjs.log) |
| `node scripts/test-agent-goal-lifecycle-host.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-goal-lifecycle-host.mjs.log) |
| `node scripts/test-agent-goal-local-model-scope.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-goal-local-model-scope.mjs.log) |
| `node scripts/test-agent-goal-media-evidence.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-goal-media-evidence.mjs.log) |
| `node scripts/test-agent-goal-model-context.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-goal-model-context.mjs.log) |
| `node scripts/test-agent-goal-multistep-delivery.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-goal-multistep-delivery.mjs.log) |
| `node scripts/test-agent-goal-observation-dispatch.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-goal-observation-dispatch.mjs.log) |
| `node scripts/test-agent-goal-preflight.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-goal-preflight.mjs.log) |
| `node scripts/test-agent-goal-process-facts.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-goal-process-facts.mjs.log) |
| `node scripts/test-agent-goal-production-loop.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-goal-production-loop.mjs.log) |
| `node scripts/test-agent-goal-prompt-preservation.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-goal-prompt-preservation.mjs.log) |
| `node scripts/test-agent-goal-quality-upstream.mjs` | 原生 Node ESM 对照 | 1 → 0 | [末次日志](scan/retry-fixtures/logs/test-agent-goal-quality-upstream.mjs.log) · [1](scan/phase-c/logs/test-agent-goal-quality-upstream.mjs.log) |
| `node scripts/test-agent-goal-quality.mjs` | 原生 Node ESM 对照 | 0 | [末次日志](scan/phase-c/logs/test-agent-goal-quality.mjs.log) |
| `node scripts/test-agent-goal-read-receipt.mjs` | 实测 esbuild 打包输入，含边界拒绝桩 | 0 | [末次日志](scan/phase-a/logs/test-agent-goal-read-receipt.mjs.log) |
| `node scripts/test-agent-goal-recovery.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-goal-recovery.mjs.log) |
| `node scripts/test-agent-goal-review-facts.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-goal-review-facts.mjs.log) |
| `node scripts/test-agent-goal-review-scope.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-goal-review-scope.mjs.log) |
| `node scripts/test-agent-goal-rework-eligibility.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-goal-rework-eligibility.mjs.log) |
| `node scripts/test-agent-goal-shared-budget.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-goal-shared-budget.mjs.log) |
| `node scripts/test-agent-goal-stop-reason.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-goal-stop-reason.mjs.log) |
| `node scripts/test-agent-goal-supervisor.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-goal-supervisor.mjs.log) |
| `node scripts/test-agent-goal-text-row-role.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-goal-text-row-role.mjs.log) |
| `node scripts/test-agent-goal-tool-validate-preflight.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-goal-tool-validate-preflight.mjs.log) |
| `node scripts/test-agent-goal-w16f.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](logs/test-agent-goal-w16f.log) |
| `node scripts/test-agent-goalrun-history.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-goalrun-history.mjs.log) |
| `node scripts/test-agent-goalrun-read-tools.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-goalrun-read-tools.mjs.log) |
| `node scripts/test-agent-goalrun-replay.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-goalrun-replay.mjs.log) |
| `node scripts/test-agent-goalrun-strict-schema.mjs` | 实测 esbuild 打包输入 | 0 → 0 | [末次日志](scan/retry-childtmp/logs/test-agent-goalrun-strict-schema.mjs.log) · [1](scan/phase-a/logs/test-agent-goalrun-strict-schema.mjs.log) |
| `node scripts/test-agent-goalrun-ui.mjs` | 无头 Vite 页面显式引入 Agent 运行时 | 0 → 0 | [末次日志](scan/retry-childtmp/logs/test-agent-goalrun-ui.mjs.log) · [1](scan/phase-b/logs/test-agent-goalrun-ui.mjs.log) |
| `node scripts/test-agent-group-adoption.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-group-adoption.mjs.log) |
| `node scripts/test-agent-group-inputs.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-group-inputs.mjs.log) |
| `node scripts/test-agent-group-output-bindings.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-group-output-bindings.mjs.log) |
| `node scripts/test-agent-group-reference-ordered.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-group-reference-ordered.mjs.log) |
| `node scripts/test-agent-group-reference-replacement.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-group-reference-replacement.mjs.log) |
| `node scripts/test-agent-group-reference-turn-guard.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-group-reference-turn-guard.mjs.log) |
| `node scripts/test-agent-group-reference-video-frames.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-group-reference-video-frames.mjs.log) |
| `node scripts/test-agent-group-reference-video.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-group-reference-video.mjs.log) |
| `node scripts/test-agent-grouped-output-consumers.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-grouped-output-consumers.mjs.log) |
| `node scripts/test-agent-h3-full-rework.mjs` | 实测 esbuild 打包输入 | 1 → 0 | [末次日志](scan/retry-fixtures/logs/test-agent-h3-full-rework.mjs.log) · [1](scan/phase-d/logs/test-agent-h3-full-rework.mjs.log) |
| `node scripts/test-agent-image-count.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-image-count.mjs.log) |
| `node scripts/test-agent-image-edit-rework.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-image-edit-rework.mjs.log) |
| `node scripts/test-agent-image-output-checks.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-b/logs/test-agent-image-output-checks.mjs.log) |
| `node scripts/test-agent-image-output-options.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-b/logs/test-agent-image-output-options.mjs.log) |
| `node scripts/test-agent-image-request-dispatch.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-image-request-dispatch.mjs.log) |
| `node scripts/test-agent-image-request-ledger.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-image-request-ledger.mjs.log) |
| `node scripts/test-agent-image-request-persistence.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-image-request-persistence.mjs.log) |
| `node scripts/test-agent-image-size-policy.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-image-size-policy.mjs.log) |
| `node scripts/test-agent-image-size-update.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-image-size-update.mjs.log) |
| `node scripts/test-agent-image-tier-context.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-image-tier-context.mjs.log) |
| `node scripts/test-agent-initial-manual-video.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-initial-manual-video.mjs.log) |
| `node scripts/test-agent-input-consumer-discovery.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-input-consumer-discovery.mjs.log) |
| `node scripts/test-agent-input-group-integration.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-input-group-integration.mjs.log) |
| `node scripts/test-agent-input-group-policy-continuity.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-input-group-policy-continuity.mjs.log) |
| `node scripts/test-agent-input-read-revalidation.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-input-read-revalidation.mjs.log) |
| `node scripts/test-agent-input-turn-signal.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-input-turn-signal.mjs.log) |
| `node scripts/test-agent-layer-group.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-layer-group.mjs.log) |
| `node scripts/test-agent-legacy-middle-input-migration.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-legacy-middle-input-migration.mjs.log) |
| `node scripts/test-agent-legacy-native-input-migration.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-legacy-native-input-migration.mjs.log) |
| `node scripts/test-agent-local-execution-scope.mjs` | 实测 esbuild 打包输入 | 1 → 0 | [末次日志](logs/local-final.log) · [1](logs/local-original.log) |
| `node scripts/test-agent-local-scope-models-signature.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-local-scope-models-signature.mjs.log) |
| `node scripts/test-agent-local-vision-capabilities.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-local-vision-capabilities.mjs.log) |
| `node scripts/test-agent-long-records.mjs` | 原生 Node ESM 对照 | 0 | [末次日志](scan/phase-c/logs/test-agent-long-records.mjs.log) |
| `node scripts/test-agent-manual-group-bindings.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-manual-group-bindings.mjs.log) |
| `node scripts/test-agent-manual-group-repeat.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-manual-group-repeat.mjs.log) |
| `node scripts/test-agent-manual-preserved-output.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-manual-preserved-output.mjs.log) |
| `node scripts/test-agent-manual-same-run-group.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-manual-same-run-group.mjs.log) |
| `node scripts/test-agent-media-integration.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-media-integration.mjs.log) |
| `node scripts/test-agent-media-offline-chain.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-media-offline-chain.mjs.log) |
| `node scripts/test-agent-media-parameters.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-media-parameters.mjs.log) |
| `node scripts/test-agent-media-request-execution.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-media-request-execution.mjs.log) |
| `node scripts/test-agent-media-text.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-media-text.mjs.log) |
| `node scripts/test-agent-media-turn-cancel.mjs` | 读取运行时源并抽取或计算 AST | 0 | [末次日志](scan/phase-a/logs/test-agent-media-turn-cancel.mjs.log) |
| `node scripts/test-agent-media-ui.mjs` | 无头 Vite 页面显式引入 Agent 运行时 | 0 → 0 | [末次日志](scan/retry-childtmp/logs/test-agent-media-ui.mjs.log) · [1](scan/phase-b/logs/test-agent-media-ui.mjs.log) |
| `node scripts/test-agent-middle-input-director.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-middle-input-director.mjs.log) |
| `node scripts/test-agent-middle-input-rebind.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-middle-input-rebind.mjs.log) |
| `node scripts/test-agent-model-cost-context.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-model-cost-context.mjs.log) |
| `node scripts/test-agent-multi-chain.mjs` | 实测 esbuild 打包输入 | 1 → 0 → 0 | [末次日志](scan/retry-childtmp/logs/test-agent-multi-chain.mjs.log) · [1](scan/phase-b/logs/test-agent-multi-chain.mjs.log)、[2](scan/retry-locations/logs/test-agent-multi-chain.mjs.log) |
| `node scripts/test-agent-multi-human.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-multi-human.mjs.log) |
| `node scripts/test-agent-multi-native-pixels.mjs` | 无头 Vite 页面显式引入 Agent 运行时 | 1 → 0 → 0 | [末次日志](scan/retry-childtmp/logs/test-agent-multi-native-pixels.mjs.log) · [1](scan/phase-c/logs/test-agent-multi-native-pixels.mjs.log)、[2](scan/retry-locations/logs/test-agent-multi-native-pixels.mjs.log) |
| `node scripts/test-agent-multi-native.mjs` | 实测 esbuild 打包输入 | 1 → 0 → 0 | [末次日志](scan/retry-childtmp/logs/test-agent-multi-native.mjs.log) · [1](scan/phase-a/logs/test-agent-multi-native.mjs.log)、[2](scan/retry-locations/logs/test-agent-multi-native.mjs.log) |
| `node scripts/test-agent-multi-parts.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-multi-parts.mjs.log) |
| `node scripts/test-agent-multi-preset.mjs` | 实测 esbuild 打包输入 | 1 → 0 → 0 | [末次日志](scan/retry-childtmp/logs/test-agent-multi-preset.mjs.log) · [1](scan/phase-d/logs/test-agent-multi-preset.mjs.log)、[2](scan/retry-locations/logs/test-agent-multi-preset.mjs.log) |
| `node scripts/test-agent-multi-runtime.mjs` | 实测 esbuild 打包输入 | 0 → 0 | [末次日志](scan/retry-childtmp/logs/test-agent-multi-runtime.mjs.log) · [1](scan/phase-a/logs/test-agent-multi-runtime.mjs.log) |
| `node scripts/test-agent-multi-submit-guard.mjs` | 读取运行时源并抽取或计算 AST | 0 | [末次日志](scan/phase-a/logs/test-agent-multi-submit-guard.mjs.log) |
| `node scripts/test-agent-multi-text-contract.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-multi-text-contract.mjs.log) |
| `node scripts/test-agent-native-consumer-batch.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-native-consumer-batch.mjs.log) |
| `node scripts/test-agent-native-image-input.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-native-image-input.mjs.log) |
| `node scripts/test-agent-native-text-group-input.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-native-text-group-input.mjs.log) |
| `node scripts/test-agent-native-video-frame-input.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-native-video-frame-input.mjs.log) |
| `node scripts/test-agent-native-video-frame-text-group.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-native-video-frame-text-group.mjs.log) |
| `node scripts/test-agent-native-video-input.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-native-video-input.mjs.log) |
| `node scripts/test-agent-native-video-text-group-input.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-native-video-text-group-input.mjs.log) |
| `node scripts/test-agent-nested-group-inputs.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-nested-group-inputs.mjs.log) |
| `node scripts/test-agent-nested-group-output.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-nested-group-output.mjs.log) |
| `node scripts/test-agent-nested-middle-input.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-nested-middle-input.mjs.log) |
| `node scripts/test-agent-nested-static-keep.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-nested-static-keep.mjs.log) |
| `node scripts/test-agent-ordered-image-batch.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-ordered-image-batch.mjs.log) |
| `node scripts/test-agent-ordered-image-input.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-ordered-image-input.mjs.log) |
| `node scripts/test-agent-ordered-image-text-group.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-ordered-image-text-group.mjs.log) |
| `node scripts/test-agent-output-consumers.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-output-consumers.mjs.log) |
| `node scripts/test-agent-output-host-scope.mjs` | esbuild.transform 编译运行时源码或片段 | 0 | [末次日志](scan/phase-c/logs/test-agent-output-host-scope.mjs.log) |
| `node scripts/test-agent-output-isolation-host.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-output-isolation-host.mjs.log) |
| `node scripts/test-agent-output-isolation.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-output-isolation.mjs.log) |
| `node scripts/test-agent-output-recovery-controller.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-output-recovery-controller.mjs.log) |
| `node scripts/test-agent-output-revalidation.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-output-revalidation.mjs.log) |
| `node scripts/test-agent-output-source-identity.mjs` | 实测 esbuild 打包输入 | 1 → 1 → 0 | [末次日志](scan/retry-fixtures/logs/test-agent-output-source-identity.mjs.log) · [1](scan/phase-a/logs/test-agent-output-source-identity.mjs.log)、[2](scan/retry-locations/logs/test-agent-output-source-identity.mjs.log) |
| `node scripts/test-agent-p18-g2-ui.mjs` | 无头 Vite 页面显式引入 Agent 运行时 | 0 → 0 | [末次日志](scan/retry-childtmp/logs/test-agent-p18-g2-ui.mjs.log) · [1](scan/phase-c/logs/test-agent-p18-g2-ui.mjs.log) |
| `node scripts/test-agent-p18-g2.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-p18-g2.mjs.log) |
| `node scripts/test-agent-p19-design-ui.mjs` | 无头 Vite 页面显式引入 Agent 运行时 | 0 → 0 | [末次日志](scan/retry-childtmp/logs/test-agent-p19-design-ui.mjs.log) · [1](scan/phase-c/logs/test-agent-p19-design-ui.mjs.log) |
| `node scripts/test-agent-p19-layout-ui.mjs` | 无头 Vite 页面显式引入 Agent 运行时 | 0 → 0 | [末次日志](scan/retry-childtmp/logs/test-agent-p19-layout-ui.mjs.log) · [1](scan/phase-c/logs/test-agent-p19-layout-ui.mjs.log) |
| `node scripts/test-agent-p19-layout.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-p19-layout.mjs.log) |
| `node scripts/test-agent-p19-titles-ui.mjs` | 无头 Vite 页面显式引入 Agent 运行时 | 0 → 0 | [末次日志](scan/retry-childtmp/logs/test-agent-p19-titles-ui.mjs.log) · [1](scan/phase-c/logs/test-agent-p19-titles-ui.mjs.log) |
| `node scripts/test-agent-p19-uiint-browser.mjs` | 无头 Vite 页面显式引入 Agent 运行时 | 0 → 0 | [末次日志](scan/retry-childtmp/logs/test-agent-p19-uiint-browser.mjs.log) · [1](scan/phase-c/logs/test-agent-p19-uiint-browser.mjs.log) |
| `node scripts/test-agent-p19-uiint.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-p19-uiint.mjs.log) |
| `node scripts/test-agent-p19-uiint2-review.mjs` | 无头 Vite 页面显式引入 Agent 运行时 | 0 → 0 | [末次日志](scan/retry-childtmp/logs/test-agent-p19-uiint2-review.mjs.log) · [1](scan/phase-c/logs/test-agent-p19-uiint2-review.mjs.log) |
| `node scripts/test-agent-paid-budget.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-paid-budget.mjs.log) |
| `node scripts/test-agent-paid-edits-chain.mjs` | 实测 esbuild 打包输入 | 0 → 0 | [末次日志](scan/retry-childtmp/logs/test-agent-paid-edits-chain.mjs.log) · [1](scan/phase-b/logs/test-agent-paid-edits-chain.mjs.log) |
| `node scripts/test-agent-paid-edits.mjs` | 实测 esbuild 打包输入 | 0 → 0 | [末次日志](scan/retry-childtmp/logs/test-agent-paid-edits.mjs.log) · [1](scan/phase-b/logs/test-agent-paid-edits.mjs.log) |
| `node scripts/test-agent-paid-enhance-chain.mjs` | 实测 esbuild 打包输入 | 0 → 0 | [末次日志](scan/retry-childtmp/logs/test-agent-paid-enhance-chain.mjs.log) · [1](scan/phase-a/logs/test-agent-paid-enhance-chain.mjs.log) |
| `node scripts/test-agent-paid-enhance.mjs` | 实测 esbuild 打包输入 | 0 → 0 | [末次日志](scan/retry-childtmp/logs/test-agent-paid-enhance.mjs.log) · [1](scan/phase-a/logs/test-agent-paid-enhance.mjs.log) |
| `node scripts/test-agent-paid-lighting-chain.mjs` | 实测 esbuild 打包输入 | 0 → 0 | [末次日志](scan/retry-childtmp/logs/test-agent-paid-lighting-chain.mjs.log) · [1](scan/phase-a/logs/test-agent-paid-lighting-chain.mjs.log) |
| `node scripts/test-agent-paid-lighting.mjs` | 实测 esbuild 打包输入 | 0 → 0 | [末次日志](scan/retry-childtmp/logs/test-agent-paid-lighting.mjs.log) · [1](scan/phase-a/logs/test-agent-paid-lighting.mjs.log) |
| `node scripts/test-agent-paid-models.mjs` | 实测 esbuild 打包输入 | 0 → 0 | [末次日志](scan/retry-childtmp/logs/test-agent-paid-models.mjs.log) · [1](scan/phase-a/logs/test-agent-paid-models.mjs.log) |
| `node scripts/test-agent-paid-region-ledger.mjs` | 实测 esbuild 打包输入 | 0 → 0 | [末次日志](scan/retry-childtmp/logs/test-agent-paid-region-ledger.mjs.log) · [1](scan/phase-a/logs/test-agent-paid-region-ledger.mjs.log) |
| `node scripts/test-agent-paid-region-scheduler.mjs` | 实测 esbuild 打包输入 | 0 → 0 | [末次日志](scan/retry-childtmp/logs/test-agent-paid-region-scheduler.mjs.log) · [1](scan/phase-a/logs/test-agent-paid-region-scheduler.mjs.log) |
| `node scripts/test-agent-paid-request-boundary.mjs` | 实测 esbuild 打包输入 | 0 → 0 | [末次日志](scan/retry-childtmp/logs/test-agent-paid-request-boundary.mjs.log) · [1](scan/phase-a/logs/test-agent-paid-request-boundary.mjs.log) |
| `node scripts/test-agent-panel-layout.mjs` | 无头 Vite 页面显式引入 Agent 运行时 | 0 | [末次日志](scan/phase-c/logs/test-agent-panel-layout.mjs.log) |
| `node scripts/test-agent-panel-media.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-panel-media.mjs.log) |
| `node scripts/test-agent-parameter-commit.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-parameter-commit.mjs.log) |
| `node scripts/test-agent-persistent-conversation-continue.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-persistent-conversation-continue.mjs.log) |
| `node scripts/test-agent-plan-resources.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-plan-resources.mjs.log) |
| `node scripts/test-agent-planning-model-context.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-planning-model-context.mjs.log) |
| `node scripts/test-agent-planning-output-boundary.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-planning-output-boundary.mjs.log) |
| `node scripts/test-agent-planning-rejection.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-planning-rejection.mjs.log) |
| `node scripts/test-agent-planning-skill-migration.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-planning-skill-migration.mjs.log) |
| `node scripts/test-agent-planning-timeout-browser.mjs` | 无头 Vite 页面显式引入 Agent 运行时 | 0 | [末次日志](scan/phase-b/logs/test-agent-planning-timeout-browser.mjs.log) |
| `node scripts/test-agent-planning-timeout.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-planning-timeout.mjs.log) |
| `node scripts/test-agent-planreq-capability-negation.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-planreq-capability-negation.mjs.log) |
| `node scripts/test-agent-planreq-coverage.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-planreq-coverage.mjs.log) |
| `node scripts/test-agent-planreq-entry.mjs` | 无头 Vite 页面显式引入 Agent 运行时 | 0 | [末次日志](scan/phase-b/logs/test-agent-planreq-entry.mjs.log) |
| `node scripts/test-agent-planreq-replay.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-planreq-replay.mjs.log) |
| `node scripts/test-agent-preferences.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-preferences.mjs.log) |
| `node scripts/test-agent-preview-gate.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-preview-gate.mjs.log) |
| `node scripts/test-agent-produced-group-video-frames.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-produced-group-video-frames.mjs.log) |
| `node scripts/test-agent-programmatic-delivery-evidence.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-programmatic-delivery-evidence.mjs.log) |
| `node scripts/test-agent-project-checkpoint.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-project-checkpoint.mjs.log) |
| `node scripts/test-agent-prompt-context-replay.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-prompt-context-replay.mjs.log) |
| `node scripts/test-agent-prompt-deliverable-contract.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-prompt-deliverable-contract.mjs.log) |
| `node scripts/test-agent-prompt-hygiene.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-prompt-hygiene.mjs.log) |
| `node scripts/test-agent-psd-design-delivery.mjs` | 读取运行时源并抽取或计算 AST | 0 | [末次日志](scan/phase-a/logs/test-agent-psd-design-delivery.mjs.log) |
| `node scripts/test-agent-psd-planning.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-psd-planning.mjs.log) |
| `node scripts/test-agent-quality-record-sections.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-quality-record-sections.mjs.log) |
| `node scripts/test-agent-read-output-preflight.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-read-output-preflight.mjs.log) |
| `node scripts/test-agent-readable-text.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-readable-text.mjs.log) |
| `node scripts/test-agent-recovery-known-terminal.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-recovery-known-terminal.mjs.log) |
| `node scripts/test-agent-replacement-source-paths.mjs`（退出 1）<br/>`node scripts/test-agent-replacement-source-paths.mjs --out=G:\Project\momo-wt\ux-m\work\build-cache\ux-s\scan\retry-locations\test-agent-replacement-source-paths\evidence`（退出 0） | 读取运行时源并抽取或计算 AST | 1 → 0 | [末次日志](scan/retry-locations/logs/test-agent-replacement-source-paths.mjs.log) · [1](scan/phase-a/logs/test-agent-replacement-source-paths.mjs.log) |
| `node scripts/test-agent-reused-asset-delivery.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-reused-asset-delivery.mjs.log) |
| `node scripts/test-agent-review-policy-scope.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-review-policy-scope.mjs.log) |
| `node scripts/test-agent-review-stability.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-review-stability.mjs.log) |
| `node scripts/test-agent-rework-cas.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-rework-cas.mjs.log) |
| `node scripts/test-agent-rework-scope-preservation.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-rework-scope-preservation.mjs.log) |
| `node scripts/test-agent-rework.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-rework.mjs.log) |
| `node scripts/test-agent-routing.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-routing.mjs.log) |
| `node scripts/test-agent-run-detail-integrity.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-run-detail-integrity.mjs.log) |
| `node scripts/test-agent-run-details-browser.mjs` | 实测 esbuild 打包输入 | 0 → 0 | [末次日志](scan/retry-childtmp/logs/test-agent-run-details-browser.mjs.log) · [1](scan/phase-b/logs/test-agent-run-details-browser.mjs.log) |
| `node scripts/test-agent-run-details-ux.mjs` | 实测 esbuild 打包输入 | 0 → 0 | [末次日志](scan/retry-childtmp/logs/test-agent-run-details-ux.mjs.log) · [1](scan/phase-a/logs/test-agent-run-details-ux.mjs.log) |
| `node scripts/test-agent-run-feed-delivery-view.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-run-feed-delivery-view.mjs.log) |
| `node scripts/test-agent-run-main-thread.mjs` | 实测 esbuild 打包输入 | 1 → 1 → 0 | [末次日志](scan/single-timing-final/logs/test-agent-run-main-thread.mjs.log) · [1](scan/phase-d/logs/test-agent-run-main-thread.mjs.log)、[2](scan/single-timing/logs/test-agent-run-main-thread.mjs.log) |
| `node scripts/test-agent-run-presentation-ui.mjs` | 实测 esbuild 打包输入 | 0 → 0 | [末次日志](scan/retry-childtmp/logs/test-agent-run-presentation-ui.mjs.log) · [1](scan/phase-a/logs/test-agent-run-presentation-ui.mjs.log) |
| `node scripts/test-agent-run-store-performance.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-d/logs/test-agent-run-store-performance.mjs.log) |
| `node scripts/test-agent-runtime-conversation-guards.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-runtime-conversation-guards.mjs.log) |
| `node scripts/test-agent-runtime.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-runtime.mjs.log) |
| `node scripts/test-agent-schema-regex-support.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-schema-regex-support.mjs.log) |
| `node scripts/test-agent-script-default-review-resume.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-script-default-review-resume.mjs.log) |
| `node scripts/test-agent-script-narrative-review.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-script-narrative-review.mjs.log) |
| `node scripts/test-agent-script-plain-body-contract.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-script-plain-body-contract.mjs.log) |
| `node scripts/test-agent-script-review-priority.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-script-review-priority.mjs.log) |
| `node scripts/test-agent-script-skill-migration.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-script-skill-migration.mjs.log) |
| `node scripts/test-agent-sections-quoted-list.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-sections-quoted-list.mjs.log) |
| `node scripts/test-agent-sections-source-priority.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-sections-source-priority.mjs.log) |
| `node scripts/test-agent-seed-update.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-seed-update.mjs.log) |
| `node scripts/test-agent-selected-input-source.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-selected-input-source.mjs.log) |
| `node scripts/test-agent-semantic-canvas-sections.mjs` | 实测 esbuild 打包输入 | 1 → 0 | [末次日志](scan/retry-fixtures/logs/test-agent-semantic-canvas-sections.mjs.log) · [1](scan/phase-a/logs/test-agent-semantic-canvas-sections.mjs.log) |
| `node scripts/test-agent-semantic-section-requirements.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-semantic-section-requirements.mjs.log) |
| `node scripts/test-agent-semantic-work-sections.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-semantic-work-sections.mjs.log) |
| `node scripts/test-agent-shared-output-acquire.mjs` | esbuild.transform 编译运行时源码或片段 | 0 | [末次日志](scan/phase-c/logs/test-agent-shared-output-acquire.mjs.log) |
| `node scripts/test-agent-shared-output-stop.mjs` | esbuild.transform 编译运行时源码或片段 | 0 | [末次日志](scan/phase-c/logs/test-agent-shared-output-stop.mjs.log) |
| `node scripts/test-agent-shared-output.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-shared-output.mjs.log) |
| `node scripts/test-agent-skill-contracts.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-skill-contracts.mjs.log) |
| `node scripts/test-agent-static-registration-durable.mjs` | 将真实模块源码作为内存 esbuild 入口 | 0 | [末次日志](scan/phase-c/logs/test-agent-static-registration-durable.mjs.log) |
| `node scripts/test-agent-static-sound-quality.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-static-sound-quality.mjs.log) |
| `node scripts/test-agent-static-text-chat.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-static-text-chat.mjs.log) |
| `node scripts/test-agent-sticker-preset.mjs` | 实测 esbuild 打包输入 | 0 → 0 | [末次日志](scan/retry-childtmp/logs/test-agent-sticker-preset.mjs.log) · [1](scan/phase-b/logs/test-agent-sticker-preset.mjs.log) |
| `node scripts/test-agent-storyboard-planning.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-storyboard-planning.mjs.log) |
| `node scripts/test-agent-subscription-admission.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-subscription-admission.mjs.log) |
| `node scripts/test-agent-svg-draw.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-svg-draw.mjs.log) |
| `node scripts/test-agent-task-display-title.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-task-display-title.mjs.log) |
| `node scripts/test-agent-task-disposition.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-task-disposition.mjs.log) |
| `node scripts/test-agent-text-count-scope.mjs` | 实测 esbuild 打包输入 | 1 → 0 | [末次日志](scan/retry-fixtures/logs/test-agent-text-count-scope.mjs.log) · [1](scan/phase-a/logs/test-agent-text-count-scope.mjs.log) |
| `node scripts/test-agent-text-deliverables.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-text-deliverables.mjs.log) |
| `node scripts/test-agent-text-feedback-scope.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-text-feedback-scope.mjs.log) |
| `node scripts/test-agent-text-field-repair.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-text-field-repair.mjs.log) |
| `node scripts/test-agent-text-length-source-scope.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-text-length-source-scope.mjs.log) |
| `node scripts/test-agent-text-no-output-checkpoint.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-text-no-output-checkpoint.mjs.log) |
| `node scripts/test-agent-text-only-task-scope.mjs` | 实测 esbuild 打包输入 | 1 → 0 | [末次日志](scan/retry-fixtures/logs/test-agent-text-only-task-scope.mjs.log) · [1](scan/phase-a/logs/test-agent-text-only-task-scope.mjs.log) |
| `node scripts/test-agent-text-review-upstream.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-text-review-upstream.mjs.log) |
| `node scripts/test-agent-text-scope-local-format.mjs` | 读取运行时源并抽取或计算 AST | 0 | [末次日志](scan/phase-a/logs/test-agent-text-scope-local-format.mjs.log) |
| `node scripts/test-agent-user-call-limits.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-b/logs/test-agent-user-call-limits.mjs.log) |
| `node scripts/test-agent-user-image-local-import.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-user-image-local-import.mjs.log) |
| `node scripts/test-agent-user-image-replacement.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-user-image-replacement.mjs.log) |
| `node scripts/test-agent-user-image-source.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-user-image-source.mjs.log) |
| `node scripts/test-agent-user-status.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-user-status.mjs.log) |
| `node scripts/test-agent-video-context-group-batch.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-video-context-group-batch.mjs.log) |
| `node scripts/test-agent-video-duration-contract.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-video-duration-contract.mjs.log) |
| `node scripts/test-agent-video-duration-policy.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-video-duration-policy.mjs.log) |
| `node scripts/test-agent-video-duration-text-group.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-video-duration-text-group.mjs.log) |
| `node scripts/test-agent-video-duration-update.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-video-duration-update.mjs.log) |
| `node scripts/test-agent-video-frame-batch-input.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-video-frame-batch-input.mjs.log) |
| `node scripts/test-agent-video-full-decode.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-video-full-decode.mjs.log) |
| `node scripts/test-agent-video-plan-options.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-agent-video-plan-options.mjs.log) |
| `node scripts/test-agent-workbench-tools.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-d/logs/test-agent-workbench-tools.mjs.log) |
| `node scripts/test-apimart-frame-upload-lifecycle.mjs` | 读取运行时源并抽取或计算 AST | 0 | [末次日志](other-runs/cpu/logs/test-apimart-frame-upload-lifecycle.mjs.log) |
| `node scripts/test-background-run.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-background-run.mjs.log) |
| `node scripts/test-blur-sharpen-runtime.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-blur-sharpen-runtime.mjs.log) |
| `node scripts/test-blur-sharpen.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/serial/logs/test-blur-sharpen.mjs.log) |
| `node scripts/test-board-agent-cold-storage-integration.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-board-agent-cold-storage-integration.mjs.log) |
| `node scripts/test-board-agent-cold-storage-ui.mjs` | 无头 Vite 页面显式引入 Agent 运行时 | 0 | [末次日志](other-runs/browser/logs/test-board-agent-cold-storage-ui.mjs.log) |
| `node scripts/test-canvas-drag-perf-runtime.mjs` | 无头 Vite 页面显式引入 Agent 运行时 | 0 | [末次日志](other-runs/serial/logs/test-canvas-drag-perf-runtime.mjs.log) |
| `node scripts/test-canvas-psd-layers.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-canvas-psd-layers.mjs.log) |
| `node scripts/test-canvas-subscription-regressions.mjs`（退出 1）<br/>`node scripts/test-canvas-subscription-regressions.mjs --retry-failures`（退出 0） | 实测 esbuild 打包输入 | 1 → 0 | [末次日志](other-runs/short-retry/logs/test-canvas-subscription-regressions.mjs.log) · [1](other-runs/serial/logs/test-canvas-subscription-regressions.mjs.log) |
| `node scripts/test-canvas-task-runtime.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-canvas-task-runtime.mjs.log) |
| `node scripts/test-canvas-wire-apply.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-canvas-wire-apply.mjs.log) |
| `node scripts/test-capability-meta.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](logs/test-capability-meta.log) |
| `node scripts/test-codex-credits-precheck.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-codex-credits-precheck.mjs.log) |
| `node scripts/test-codex-key-order.mjs` | 实测 esbuild 打包输入 | 0 → 0 | [末次日志](scan/retry-childtmp/logs/test-codex-key-order.mjs.log) · [1](scan/phase-a/logs/test-codex-key-order.mjs.log) |
| `node scripts/test-codex-recovery-adoption.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-codex-recovery-adoption.mjs.log) |
| `node scripts/test-codex-schema-types.mjs` | 实测 esbuild 打包输入 | 0 → 0 | [末次日志](scan/retry-childtmp/logs/test-codex-schema-types.mjs.log) · [1](scan/phase-a/logs/test-codex-schema-types.mjs.log) |
| `node scripts/test-codex-strict-adapter.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-codex-strict-adapter.mjs.log) |
| `node scripts/test-codex-strict-required.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-codex-strict-required.mjs.log) |
| `node scripts/test-codex-structured-output.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](scan/phase-a/logs/test-codex-structured-output.mjs.log) |
| `node scripts/test-comfy-branches.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-comfy-branches.mjs.log) |
| `node scripts/test-comfy-execution.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-comfy-execution.mjs.log) |
| `node scripts/test-comfy-input-map.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-comfy-input-map.mjs.log) |
| `node scripts/test-comfy-job-lifecycle.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-comfy-job-lifecycle.mjs.log) |
| `node scripts/test-comfy-output-recovery.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-comfy-output-recovery.mjs.log) |
| `node scripts/test-comfy-upload.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-comfy-upload.mjs.log) |
| `node scripts/test-comfy-video-recovery.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-comfy-video-recovery.mjs.log) |
| `node scripts/test-comfy-widget-meta.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-comfy-widget-meta.mjs.log) |
| `node scripts/test-director-apimart-frame-lifecycle.mjs` | 读取运行时源并抽取或计算 AST | 0 | [末次日志](other-runs/cpu/logs/test-director-apimart-frame-lifecycle.mjs.log) |
| `node scripts/test-director-audio-title-render.mjs` | 实测 esbuild 打包输入 | 1 → 0 | [末次日志](other-runs/native-read/logs/test-director-audio-title-render.mjs.log) · [1](other-runs/serial/logs/test-director-audio-title-render.mjs.log) |
| `node scripts/test-director-capability-project-scope.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-director-capability-project-scope.mjs.log) |
| `node scripts/test-director-checkpoint-errors.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-director-checkpoint-errors.mjs.log) |
| `node scripts/test-director-delivery.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-director-delivery.mjs.log) |
| `node scripts/test-director-p1-timeline.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-director-p1-timeline.mjs.log) |
| `node scripts/test-director-persistence.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-director-persistence.mjs.log) |
| `node scripts/test-director-prompt-persistence.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-director-prompt-persistence.mjs.log) |
| `node scripts/test-director-prompt-review.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-director-prompt-review.mjs.log) |
| `node scripts/test-director-stale-output.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-director-stale-output.mjs.log) |
| `node scripts/test-edit-resolution-compose.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-edit-resolution-compose.mjs.log) |
| `node scripts/test-enhance-batch-runtime.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-enhance-batch-runtime.mjs.log) |
| `node scripts/test-enhance-batch.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-enhance-batch.mjs.log) |
| `node scripts/test-enhance-hybrid-artifacts.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-enhance-hybrid-artifacts.mjs.log) |
| `node scripts/test-enhance-hybrid-real-cli.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-enhance-hybrid-real-cli.mjs.log) |
| `node scripts/test-enhance-hybrid-runtime.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/browser/logs/test-enhance-hybrid-runtime.mjs.log) |
| `node scripts/test-enhance-hybrid-worker.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/dist/logs/test-enhance-hybrid-worker.mjs.log) |
| `node scripts/test-enhance-hybrid.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-enhance-hybrid.mjs.log) |
| `node scripts/test-enhance-seedvr.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/browser/logs/test-enhance-seedvr.mjs.log) |
| `node scripts/test-enhance-vector-colors.mjs` | 实测 esbuild 打包输入 | 1 → 0 | [末次日志](other-runs/fixture1/logs/test-enhance-vector-colors.mjs.log) · [1](other-runs/cpu/logs/test-enhance-vector-colors.mjs.log) |
| `node scripts/test-enhance-vector-precheck.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/serial/logs/test-enhance-vector-precheck.mjs.log) |
| `node scripts/test-enhance-vector.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-enhance-vector.mjs.log) |
| `node scripts/test-enhance-vosr.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/browser/logs/test-enhance-vosr.mjs.log) |
| `node scripts/test-gpt-image-26-inputs.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/browser/logs/test-gpt-image-26-inputs.mjs.log) |
| `node scripts/test-gpt-image-26-markup.mjs` | 实测 esbuild 打包输入 | 1 → 0 | [末次日志](other-runs/fixture1/logs/test-gpt-image-26-markup.mjs.log) · [1](other-runs/browser/logs/test-gpt-image-26-markup.mjs.log) |
| `node scripts/test-gpt-image-26.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-gpt-image-26.mjs.log) |
| `node scripts/test-group-toolbar-regressions.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/serial/logs/test-group-toolbar-regressions.mjs.log) |
| `node scripts/test-grsai-image-spec.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-grsai-image-spec.mjs.log) |
| `node scripts/test-image-caption.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-image-caption.mjs.log) |
| `node scripts/test-image-continuity.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-image-continuity.mjs.log) |
| `node scripts/test-image-param-support.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-image-param-support.mjs.log) |
| `node scripts/test-image-request-compat.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-image-request-compat.mjs.log) |
| `node scripts/test-local-mcp-processing.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-local-mcp-processing.mjs.log) |
| `node scripts/test-local-mcp.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/serial/logs/test-local-mcp.mjs.log) |
| `node scripts/test-mock-provider-billing.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-mock-provider-billing.mjs.log) |
| `node scripts/test-mock-provider.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-mock-provider.mjs.log) |
| `node scripts/test-multiselect-reverse.mjs` | 实测 esbuild 打包输入 | 1 → 0 | [末次日志](other-runs/fixture1/logs/test-multiselect-reverse.mjs.log) · [1](other-runs/cpu/logs/test-multiselect-reverse.mjs.log) |
| `node scripts/test-negative-image-reconcile.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-negative-image-reconcile.mjs.log) |
| `node scripts/test-node-edit-assets-ui.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/browser/logs/test-node-edit-assets-ui.mjs.log) |
| `node scripts/test-node-feedback-ui.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/browser/logs/test-node-feedback-ui.mjs.log) |
| `node scripts/test-p10d3-regressions.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/serial/logs/test-p10d3-regressions.mjs.log) |
| `node scripts/test-p13-integration-runtime.mjs` | 实测 esbuild 打包输入 | 1 → 1 → 0 | [末次日志](other-runs/known2/logs/test-p13-integration-runtime.mjs.log) · [1](other-runs/browser/logs/test-p13-integration-runtime.mjs.log)、[2](other-runs/fixture1/logs/test-p13-integration-runtime.mjs.log) |
| `node scripts/test-p13-perf-suite.mjs`（退出 1）<br/>`node scripts/test-p13-perf-suite.mjs test-vector-terminal-state-runtime.mjs test-vector-draft-perf.mjs test-vector-completion-runtime.mjs test-parts-rendered-cache-runtime.mjs`（退出 1）<br/>`node scripts/test-p13-perf-suite.mjs test-vector-terminal-state-runtime.mjs`（退出 0） | 实测 esbuild 打包输入 | 1 → 1 → 0 | [末次日志](other-runs/audit4/logs/test-p13-perf-suite.mjs.log) · [1](other-runs/serial/logs/test-p13-perf-suite.mjs.log)、[2](other-runs/repair3/logs/test-p13-perf-suite.mjs.log) |
| `node scripts/test-p18-w4-registration.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/serial/logs/test-p18-w4-registration.mjs.log) |
| `node scripts/test-parts-assemble.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-parts-assemble.mjs.log) |
| `node scripts/test-parts-comfy-engine.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-parts-comfy-engine.mjs.log) |
| `node scripts/test-parts-cross-origin.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/serial/logs/test-parts-cross-origin.mjs.log) |
| `node scripts/test-parts-fingerprint.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/serial/logs/test-parts-fingerprint.mjs.log) |
| `node scripts/test-parts-font-files.mjs` | 实测 esbuild 打包输入 | 1 → 0 | [末次日志](other-runs/fixture1/logs/test-parts-font-files.mjs.log) · [1](other-runs/browser/logs/test-parts-font-files.mjs.log) |
| `node scripts/test-parts-font-latin.mjs` | 实测 esbuild 打包输入 | 1 → 0 | [末次日志](other-runs/fixture1/logs/test-parts-font-latin.mjs.log) · [1](other-runs/browser/logs/test-parts-font-latin.mjs.log) |
| `node scripts/test-parts-font-match.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-parts-font-match.mjs.log) |
| `node scripts/test-parts-mask.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-parts-mask.mjs.log) |
| `node scripts/test-parts-merge-text.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/browser/logs/test-parts-merge-text.mjs.log) |
| `node scripts/test-parts-ocr-auto-runtime.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/serial/logs/test-parts-ocr-auto-runtime.mjs.log) |
| `node scripts/test-parts-p5b-suite.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/dist/logs/test-parts-p5b-suite.mjs.log) |
| `node scripts/test-parts-p6b-suite.mjs`（退出 1）<br/>`node scripts/test-parts-p6b-suite.mjs after detect`（退出 1）<br/>`node scripts/test-parts-p6b-suite.mjs after screenshot`（退出 0） | 实测 esbuild 打包输入 | 1 → 1 → 0 | [末次日志](other-runs/p6b-screen/logs/test-parts-p6b-suite.mjs.log) · [1](other-runs/dist/logs/test-parts-p6b-suite.mjs.log)、[2](other-runs/p6b-detect/logs/test-parts-p6b-suite.mjs.log) |
| `node scripts/test-parts-p6c-suite.mjs`（退出 1 → 1）<br/>`node scripts/test-parts-p6c-suite.mjs after poster-psd`（退出 0） | 实测 esbuild 打包输入 | 1 → 1 → 0 | [末次日志](other-runs/repair3/logs/test-parts-p6c-suite.mjs.log) · [1](other-runs/dist/logs/test-parts-p6c-suite.mjs.log)、[2](other-runs/known2/logs/test-parts-p6c-suite.mjs.log) |
| `node scripts/test-parts-recognition-runtime.mjs` | 实测 esbuild 打包输入 | 1 → 0 | [末次日志](other-runs/fixture1/logs/test-parts-recognition-runtime.mjs.log) · [1](other-runs/browser/logs/test-parts-recognition-runtime.mjs.log) |
| `node scripts/test-parts-redraw-background.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-parts-redraw-background.mjs.log) |
| `node scripts/test-parts-redraw-parallel-runtime.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/serial/logs/test-parts-redraw-parallel-runtime.mjs.log) |
| `node scripts/test-parts-selection-regressions.mjs`（退出 1）<br/>`node scripts/test-parts-selection-regressions.mjs parts-box-lock`（退出 0） | 实测 esbuild 打包输入 | 1 → 0 | [末次日志](other-runs/repair3/logs/test-parts-selection-regressions.mjs.log) · [1](other-runs/serial/logs/test-parts-selection-regressions.mjs.log) |
| `node scripts/test-parts-text-color-real.mjs` | 实测 esbuild 打包输入 | 1 → 1 → 0 | [末次日志](other-runs/known2/logs/test-parts-text-color-real.mjs.log) · [1](other-runs/browser/logs/test-parts-text-color-real.mjs.log)、[2](other-runs/fixture1/logs/test-parts-text-color-real.mjs.log) |
| `node scripts/test-parts-text-dedup.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/browser/logs/test-parts-text-dedup.mjs.log) |
| `node scripts/test-parts-text-only.mjs` | 实测 esbuild 打包输入 | 1 → 0 | [末次日志](other-runs/fixture1/logs/test-parts-text-only.mjs.log) · [1](other-runs/browser/logs/test-parts-text-only.mjs.log) |
| `node scripts/test-parts-text-p18-runtime.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/browser/logs/test-parts-text-p18-runtime.mjs.log) |
| `node scripts/test-parts-text-p18-unit.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-parts-text-p18-unit.mjs.log) |
| `node scripts/test-parts-text-quality-runtime.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/dependent/logs/test-parts-text-quality-runtime.mjs.log) |
| `node scripts/test-parts-text-quality.mjs` | 实测 esbuild 打包输入 | 1 → 0 | [末次日志](other-runs/fixture1/logs/test-parts-text-quality.mjs.log) · [1](other-runs/browser/logs/test-parts-text-quality.mjs.log) |
| `node scripts/test-parts-text-refresh-runtime.mjs` | 实测 esbuild 打包输入 | 1 → 0 | [末次日志](other-runs/fixture1/logs/test-parts-text-refresh-runtime.mjs.log) · [1](other-runs/browser/logs/test-parts-text-refresh-runtime.mjs.log) |
| `node scripts/test-parts-text-repair-integration.mjs` | 实测 esbuild 打包输入 | 1 → 0 | [末次日志](other-runs/fixture1/logs/test-parts-text-repair-integration.mjs.log) · [1](other-runs/browser/logs/test-parts-text-repair-integration.mjs.log) |
| `node scripts/test-parts-text-repair-quality.mjs` | 实测 esbuild 打包输入 | 1 → 0 | [末次日志](other-runs/fixture1/logs/test-parts-text-repair-quality.mjs.log) · [1](other-runs/browser/logs/test-parts-text-repair-quality.mjs.log) |
| `node scripts/test-parts-text-repair-runtime.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/browser/logs/test-parts-text-repair-runtime.mjs.log) |
| `node scripts/test-parts-text-sheet-runtime.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/browser/logs/test-parts-text-sheet-runtime.mjs.log) |
| `node scripts/test-parts-text-vector-runtime.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/browser/logs/test-parts-text-vector-runtime.mjs.log) |
| `node scripts/test-poster-alpha-pdf.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-poster-alpha-pdf.mjs.log) |
| `node scripts/test-poster-p9e-runtime.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/browser/logs/test-poster-p9e-runtime.mjs.log) |
| `node scripts/test-poster-pipeline.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-poster-pipeline.mjs.log) |
| `node scripts/test-poster-product-psd.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-poster-product-psd.mjs.log) |
| `node scripts/test-poster-psd.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/serial/logs/test-poster-psd.mjs.log) |
| `node scripts/test-precision-manual.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-precision-manual.mjs.log) |
| `node scripts/test-psd-export-capability.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-psd-export-capability.mjs.log) |
| `node scripts/test-psd-export-host.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-psd-export-host.mjs.log) |
| `node scripts/test-psd-export-ui.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/browser/logs/test-psd-export-ui.mjs.log) |
| `node scripts/test-quick-elements-runtime.mjs` | 实测 esbuild 打包输入 | 1 → 0 | [末次日志](other-runs/fixture1/logs/test-quick-elements-runtime.mjs.log) · [1](other-runs/browser/logs/test-quick-elements-runtime.mjs.log) |
| `node scripts/test-quick-elements.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-quick-elements.mjs.log) |
| `node scripts/test-run-chips-runtime.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/serial/logs/test-run-chips-runtime.mjs.log) |
| `node scripts/test-run-task-coverage.mjs` | 读取运行时源并抽取或计算 AST | 0 | [末次日志](logs/test-run-task-coverage.log) |
| `node scripts/test-run-window.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-run-window.mjs.log) |
| `node scripts/test-scene-runner.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-scene-runner.mjs.log) |
| `node scripts/test-sticker-requirements.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-sticker-requirements.mjs.log) |
| `node scripts/test-stk-agent-titles-ui.mjs` | 无头 Vite 页面显式引入 Agent 运行时 | 0 | [末次日志](other-runs/browser/logs/test-stk-agent-titles-ui.mjs.log) |
| `node scripts/test-svg-draw-budget.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-svg-draw-budget.mjs.log) |
| `node scripts/test-svg-draw-ui.mjs` | 无头 Vite 页面显式引入 Agent 运行时 | 0 | [末次日志](other-runs/browser/logs/test-svg-draw-ui.mjs.log) |
| `node scripts/test-ux-f-walkthrough.mjs` | 无头 Vite 页面显式引入 Agent 运行时 | 0 | [末次日志](other-runs/serial/logs/test-ux-f-walkthrough.mjs.log) |
| `node scripts/test-ux-h-skills.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-ux-h-skills.mjs.log) |
| `node scripts/test-vector-background-candidate.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-vector-background-candidate.mjs.log) |
| `node scripts/test-vector-draft-perf.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/serial/logs/test-vector-draft-perf.mjs.log) |
| `node scripts/test-vector-glyph-editor.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/browser/logs/test-vector-glyph-editor.mjs.log) |
| `node scripts/test-vector-parts-status.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-vector-parts-status.mjs.log) |
| `node scripts/test-vector-rebuild-core.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/browser/logs/test-vector-rebuild-core.mjs.log) |
| `node scripts/test-vector-rebuild-lifecycle.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/browser/logs/test-vector-rebuild-lifecycle.mjs.log) |
| `node scripts/test-vector-rebuild-media.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/serial/logs/test-vector-rebuild-media.mjs.log) |
| `node scripts/test-vector-rebuild-ui-actions.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/browser/logs/test-vector-rebuild-ui-actions.mjs.log) |
| `node scripts/test-vector-reference-projective-integration-ui.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/projective/logs/test-vector-reference-projective-integration-ui.mjs.log) |
| `node scripts/test-vector-reference-projective-integration.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/browser/logs/test-vector-reference-projective-integration.mjs.log) |
| `node scripts/test-vector-reference-redraw-editor-ui.mjs` | 实测 esbuild 打包输入 | 1 → 0 | [末次日志](other-runs/fixture1/logs/test-vector-reference-redraw-editor-ui.mjs.log) · [1](other-runs/browser/logs/test-vector-reference-redraw-editor-ui.mjs.log) |
| `node scripts/test-vector-reference-redraw-editor.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-vector-reference-redraw-editor.mjs.log) |
| `node scripts/test-vector-reference-redraw-lifecycle.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/browser/logs/test-vector-reference-redraw-lifecycle.mjs.log) |
| `node scripts/test-vector-reference-redraw-media.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-vector-reference-redraw-media.mjs.log) |
| `node scripts/test-vector-reference-source-reference.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-vector-reference-source-reference.mjs.log) |
| `node scripts/test-vector-reference.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-vector-reference.mjs.log) |
| `node scripts/test-vector-stage-ui.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/browser/logs/test-vector-stage-ui.mjs.log) |
| `node scripts/test-vector-structure-analysis.mjs` | 实测 esbuild 打包输入 | 0 → 0 | [末次日志](other-runs/port-check/logs/test-vector-structure-analysis.mjs.log) · [1](other-runs/browser/logs/test-vector-structure-analysis.mjs.log) |
| `node scripts/test-vector-structure-review.mjs` | 实测 esbuild 打包输入 | 0 → 0 | [末次日志](other-runs/fixture1/logs/test-vector-structure-review.mjs.log) · [1](other-runs/browser/logs/test-vector-structure-review.mjs.log) |
| `node scripts/test-vector-structured-i3b.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-vector-structured-i3b.mjs.log) |
| `node scripts/test-vector-structured-panel.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-vector-structured-panel.mjs.log) |
| `node scripts/test-vector-svg-audit.mjs` | 实测 esbuild 打包输入 | 1 → 0 | [末次日志](other-runs/fixture1/logs/test-vector-svg-audit.mjs.log) · [1](other-runs/browser/logs/test-vector-svg-audit.mjs.log) |
| `node scripts/test-vector-text-plan.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/serial/logs/test-vector-text-plan.mjs.log) |
| `node scripts/test-vector-vspeed-suite.mjs` | 实测 esbuild 打包输入 | 1 → 0 | [末次日志](other-runs/audit4/logs/test-vector-vspeed-suite.mjs.log) · [1](other-runs/dist/logs/test-vector-vspeed-suite.mjs.log) |
| `node scripts/test-vector-vspeed-timings.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/serial/logs/test-vector-vspeed-timings.mjs.log) |
| `node scripts/test-video-preset-duration.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-video-preset-duration.mjs.log) |
| `node scripts/test-video-preset-preflight.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-video-preset-preflight.mjs.log) |
| `node scripts/test-voice-input.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-voice-input.mjs.log) |
| `node scripts/test-workspace-state.mjs` | 实测 esbuild 打包输入 | 0 | [末次日志](other-runs/cpu/logs/test-workspace-state.mjs.log) |
