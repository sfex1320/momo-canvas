# P14-R1 回归驱动提速

只改驱动、策略、驱动自测、Rust worktree 脚本及本目录证据。产品源码、其他业务测试断言和本地 `.cargo/config.toml` 保留输入基线；不提交、不推送、不启动 MOMO、不调用模型或外部 Agent。

## 原因与实现

旧驱动串行执行全部叶子；`--resume` 对整仓输入做一次相等判断，一处变动就拒绝续跑。四个布局测试由父进程临时修改 `process.env` 后启动 Vite，也不能直接并发。

现按测试计算 SHA-256 指纹，按资源分队调度；这些改变不删除测试，不放宽失败分类。`summary.json` 保留 schemaVersion 2、原有结果/计时重试/预期失败/源码和旧证据守门字段，包括 `verificationInputs` 的 scripts、fixtures、config、environment、node；新增每项 `cached/lane/fingerprint`、顶层缓存数量、`elapsedMs`、并发配置和 `maxParallel`。

## 输入集合

采用任务给定的第二条路线：TypeScript AST 静态找脚本入口和递归辅助模块，抽取可确定的 esbuild `entryPoints` / `stdin.contents`，再用 esbuild `metafile.inputs` 求实际源码闭包。分析只打包，不执行测试模块，`write:false`，不写 dist。静态 `require` 也纳入辅助模块闭包；嵌套 src 依赖由 esbuild 处理。

遇到浏览器/Vite、自定义插件或解析规则、动态文件读取、无法确定的动态模块、Worker/URL、未解析入口等情况，保守使用全部 `src/**` 和 `scripts/**`。不靠文件名猜一个较小的 src 集合。当前真实清单只有 `test-parts-text-color.mjs` 能证明精确闭包完整，其余使用保守集合；所以源码变动后的增量收益有限，无变动缓存和并行才是本轮主要收益。没有把合成项目的选择性命中率当作真实套件命中率。

指纹还包括：

- 脚本及辅助文件/源码的内容摘要，根目录 package.json、现有锁文件、tsconfig*.json、vite.config.ts。
- Node 版本/平台/架构、驱动及策略内容摘要和策略版本。
- MOMO、MOMO_QA_RUN_*、P13、VECTOR、Node、Rust/Cargo/ORT、Python、代理等行为环境。环境值只保存摘要，不将令牌写进清单。调度数量、端口、运行标签、no-cache 等控制项不污染行为指纹；输出根目录单独纳入。
- Rust/cargo/真实环境测试的 `src-tauri/src/**`、Cargo.toml、Cargo.lock、build.rs 和本地 cargo 配置。
- 策略声明的夹具；未声明时用 `work/build-cache/parts-fixtures`、`work/build-cache/vector-samples`、`work/vector-quality`、`转矢量测试`、`docs/qa` 的文件列表、大小、mtime。缺失根也记录，补齐夹具会失效。docs/qa 整体纳入是对历史基线的保守处理。

排除运行自己的 cache/evidence/results 目录，以及本轮 `docs/qa/p14/r1` 输出；本目录没有业务基线。枚举不递归跟随链接点。每轮的内容摘要和夹具枚举在内存复用，每轮开始重新读取。

`--list`、`--dry-run`、`--inputs` 都输出完整计划而不跑测试。每项 `inputs.fileSet` 指向顶层 `inputSets`，`fixtureSet` 指向 `fixtureSets`，避免给 165 项重复写同一份大清单；`staticScripts/srcEntries/reasons` 便于审计。清单指纹是输入预检值，实际结果还包含已完成生产者的指纹和产物摘要。

## 缓存与前置依赖

默认缓存为 `work/build-cache/integ-cache/results.json`，可用 `MOMO_QA_RESULTS_CACHE` 指定本工作区 G 盘路径。按测试名存指纹、状态、原始/有效退出码、时间、日志、产物清单。只复用相同指纹的 passed 或登记 expected-failure；后者仍保留非零退出码，统计不计作通过。命中输出“缓存”，当轮耗时为 0，保留原日志及实际执行端口。

失败、超时、未执行、日志丢失、生产者产物丢失/变化均重跑或重新判定阻断。消费者仍要求生产者严格 passed，expected-failure 不能放行。四组原有依赖继续保留，颜色结果、优化结果、投影文件、快照的实际产物也参与验证。源码/旧证据守门失败时，该轮记录禁止后续复用。

`--no-cache` 或 `MOMO_QA_NO_CACHE=1` 强制重跑。计时/性能测量、链路冒烟、tsc/build 不用缓存。原有计时敏感首次失败只重试一次，前后两次退出码继续单独记录。

`--resume` 现在是新指纹缓存的兼容别名：不再要求整个旧 summary 完全相同，也不读取旧 summary 来复用；输入变化的测试自动重跑。旧 summary 不会被导入成新缓存。`--inputs` 从旧全局摘要改为新计划的别名。

## 队列与共享位置

总并发默认 `max(1,min(6,floor(逻辑核数/4)))`，可用 `MOMO_QA_JOBS` 设置。浏览器默认最多 2 路（可用 `MOMO_QA_BROWSER_JOBS` 调整），也受总并发约束。CPU 测试并发；Rust/GPU/Python、计时和固定共享写入进入独占串行队列，运行时排空其他队列。独占比仅避开重浏览器更保守，避免测量污染和共享文件竞争。

每项仍独立设置 TEMP/TMP/TMPDIR、MOMO_QA_CACHE/EVIDENCE/OUT、Vite 缓存。端口从池中租借，子进程及服务完全退出后归还；默认 1510–1549，可用 MOMO_QA_PORT / MOMO_QA_PORT_END 改池。并发数超过池容量直接报错，不越界借端口。

原 `shared` 四项改为独立 Vite 子进程，各自继承本项环境，不修改父进程环境；通过 IPC 关闭服务。沿用共用 Vite 约束：strictPort、独立 cache、限定 optimizeDeps.entries，watch 忽略 work/docs/src-tauri。

固定 p11-w6/runtime、p11-w2、p11-w5/comfy-ui、qa/p10b、p13-runchips、p13-perf/palette-worker、SVG/投影 .build、历史 review-independent 输出及 cpuprofile 等已列入策略 `serialModules`；其他明确固定写入由审计保守串行。没有为此修改辅助函数或其他业务测试逻辑。完整分队和理由见 [real-plan.json](real-plan.json)，串行审计见 [shared-write-audit.json](shared-write-audit.json)。原 oldEvidenceChanges 守门保留，串行不豁免覆盖历史证据。

## 每轮必跑的链路冒烟

默认完整/定向运行都会补齐以下 7 项，不吃缓存；`--smoke` 只选这些项及必要前置。目标总耗时 ≤600 秒；本轮按任务约束没有执行真实冒烟集，是否达标待沙箱外实测。

| 测试 | 选择理由 |
| --- | --- |
| test-p13-integ-driver | 生产依赖、清单、严格失败分类 |
| test-p13-integration-runtime | 识别→重绘→文字→组装→PSD/PDF/SVG 合同 |
| test-vector-structure-optimize | 结构化管线→优化→验证→前后切换 |
| test-vector-parts-vision-runtime | 识别→部件→模块 Worker→矢量结果 |
| test-parts-vector-runner-runtime | 拆件→虚拟矢量宿主→执行→回填 |
| test-run-chips-runtime | 任务状态→运行提示 UI |
| test-run-flow-outcome | 上游→流程执行→本轮结果判定 |

上述 IPC/模型桩不能代替真实 Rust PDF、GPU、OCR/LaMa 或付费视觉模型验收。真实环境项仍按原开关单独登记。

## 常驻 Rust worktree

仅编写 [rust-worktree.ps1](../../../../scripts/dev/rust-worktree.ps1)，本轮没有执行 init/reset/status 或 cargo。语法检查不证明其真实运行效果。

```powershell
./scripts/dev/rust-worktree.ps1 init
./scripts/dev/rust-worktree.ps1 reset -Base 8ab06264fc7123d3640aa43771c235057355fae9
./scripts/dev/rust-worktree.ps1 reset -Base HEAD -SyncSourceChanges
./scripts/dev/rust-worktree.ps1 status
./scripts/dev/rust-worktree.ps1 init -Name rust-2
```

固定 `G:/Project/momo-wt/rust-1` / `codex/rust-1`，Name 可选 rust-2。Repository/Source 默认脚本所在仓库顶层；只在专用 linked worktree 内重置，核对顶层、common-dir、专用分支及非链接父目录，拒绝主仓和非 G 盘。

init 写该 worktree 的 cargo target/TEMP/ORT 配置，链接只读复用 node_modules，按需复制未入库 models/sr（CopyPaths 可选 models 下资产）。reset 先恢复被本地化的 cargo 配置，再恢复基线；提交用 `git reset --hard`，树对象不能传给 reset，因此用 `reset --hard HEAD` 后 `read-tree --reset -u <tree>`，不创建合成提交。树基线会保留为 index 相对 HEAD 的差异，baseline 状态文件另记 tree，status 的 headTree 是 HEAD 的树。可选同步 Source 未提交的 src/scripts 文件及删除，再写回本地配置并核对 cargo metadata 的 target_directory。

clean 固定 `-fd`，不加 -x，显式保留 src-tauri/target、work、node_modules；基线若跟踪保护区或把 src-tauri 变成文件即拒绝。每次删除前先列出非保护区 ReparsePoint，再以原生非递归操作解除；不遍历/删除 target/work。**实现差异：当前 Windows 工具安全约束禁止把 PowerShell 枚举结果送给 cmd 删除，因此使用 .NET 非递归 unlink，没有使用原要求的 cmd /c rmdir。** 不改系统 TEMP、用户账户或全局配置，不清 Cargo 增量 target。

## 验收与实际值

所有任务和临时文件在本 worktree 的 G 盘；只运行合成子进程、驱动断言、静态检查、tsc。详见 [summary.json](summary.json)。

| 检查 | 退出码 / 结果 |
| --- | --- |
| 初始合成测试对旧驱动 | 1：缺少 createPlan 导出，确认基线失败 |
| node scripts/test-p14-integ-runner.mjs | 0；15 类检查及汇总兼容、定向补冒烟断言通过 |
| node scripts/test-p13-integ-driver.mjs | 0；原清单/分类/重试断言保留 |
| node node_modules/typescript/bin/tsc --noEmit | 0 |
| --list / --dry-run 实际测试清单 | 0；只生成计划，未执行业务测试 |
| Node --check / PowerShell AST / git diff --check | 0；Rust 脚本未执行 |

最终合成同一伪项目：冷跑 1657ms → 无改动复跑 253ms，实际并发峰值 3，浏览器峰值 2。只代表伪测试的缓存/调度，不代表真实套件提速。覆盖了 A→B 间接依赖、未受影响命中、递归辅助/require、配置/环境/夹具失效、失败/超时/未执行重跑、expected-failure 非零码、生产者阻断和丢失产物、冒烟不缓存、定向补冒烟、串行互斥、真实 HTTP 端口及共享服务进程环境隔离、no-cache/resume。

真实计划生成 3306ms，165 项分为 CPU 55 / 浏览器 63 / 独占 47；`--list` 与 `--dry-run` 的测试指纹相同。已核对拆件集合包含 vectorRebuild 链路、Rust 集合包含 Cargo/原生源码，并将 781 个产品源码文件与给定基线树逐项比较，未改变产品源码。

合成测试有意制造的 code=1、code=124、not-run 是被断言的场景，不是产品回归结果。沙箱中 taskkill 返回访问拒绝（exit=1），超时子进程约 2.1 秒后自然退出；记录保留 timedOut、有效 code=124、实际 processExitCode 和 termination 错误，禁止缓存，没有换工具绕过。**沙箱内未验证强制终止进程树成功**；共享服务的正常 IPC 关闭已由伪 Vite 验证。

原驱动自测仅有两处适配：固定 1485 改为 MOMO_QA_PORT（默认 1510），对应断言改为验证传入端口；spawnSync 的 maxBuffer 增至 16MiB 以容纳输入集合。没有删除或放松业务/失败分类/计时重试断言，也没有需要因新语义删除的旧 resume 断言。

## 待沙箱外对照

主仓当前回归结束后，再以相同 jobs/端口/原生开关运行：`--no-cache` 冷启动并行全量、无改动复跑、改一个底层文件后的复跑。核对受影响闭包、预期失败非零码、oldEvidenceChanges、真实原生项、冒烟 ≤10 分钟和总耗时。当前 worktree 缺真实矢量夹具，不能将计划或合成测试当作真实质量通过；真实性能数字及 Rust 脚本运行效果均未验。

收尾清理被自动审批拒绝，返回 `blocked by policy`，未提供更细原因；整条命令未执行。已停止清理，没有换工具绕过。本轮临时产物保留在 `work/build-cache/p14-r1`（5,452,762 字节 / 1000 文件，约 5.20MiB），释放 0 字节；代码和本目录验收证据不受影响。
