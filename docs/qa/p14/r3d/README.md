# P14-R3d 连续渐变真实矩阵分片

基线树 `7821f79969dc9542a935fed4a24a13d42d230127`，工作区仅 `G:/Project/momo-wt/p14-r3d`。由本人实施，不使用 Agent，不提交、不推送，不修改产品源码、阈值或其他业务测试。

## 方案与验收计划

- [x] 保持无分片变量的原测试代码与子进程规则不变；分片分支使用 shardCases 选择完整用例。
- [x] 20 项固定矩阵（qihang/frame/vertical/newyear/arch × auto/2/4/8），普通 10 片、全速 20 片，按原始稳定顺序取模；检查全片分配的并集和唯一性。
- [x] 分片调度原有单用例子进程，每个子进程完成原算法、全部质量门和真实浏览器 SVG 审计。准备步骤每片/每个子进程执行，避免跨片共享生成文件；不存在可以仅在第 0 片执行的独立单元检查。
- [x] 每片写 case-results.json 和 after-real-results.json；驱动先核对部分结果完整性，全部片合并后调用未改动的 classifyContinuous，保留逐门精确预期失败规则。
- [x] 只实跑最快一片：全速 20 片的零基第 9 片 vertical/2；历史用例耗时 40,058.97ms。其余只做纯协议、分配与合并数据检查，不执行真实管线。

历史全套墙钟约 682 秒。历史 20 项用例耗时的最长项为 arch/8：207,390.8606ms，已超过严格 180 秒；20 片是保留原逐用例断言的最细粒度，不能通过重复、拆散质量门或改变期望值来伪造达标。全速“约 3 分钟/片”仍须主仓完整验证，不宣称所有片低于 180 秒。

## 改动与协议

| 文件 | 改动 |
| --- | --- |
| `scripts/test-vector-continuous-gradient-real.mjs` | 新增分片分支；无分片的原执行体连 CRLF 换行也逐字不变。每片先检查分配总数、唯一性、并集，再按 shardCases 返回的列表执行 |
| `scripts/qa/p13-integ-policy.mjs` | **仅增加该测试的一项** `{shards:{normal:10,full:20}}`，原 classifyContinuous 和 continuousKnownFailures 完全未改 |
| `scripts/qa/continuous-gradient-shards.mjs` | 专用部分报告验证、完整合并；不包含新的业务阈值 |
| `scripts/run-p13-integ.mjs` | 仅为该测试增加完整报告读取/指纹/缓存核验，以及全部分片到齐后的原矩阵分类入口；其他测试不走此分支 |

稳定顺序为夹具优先：qihang、frame、vertical、newyear、arch；每张依次 auto、2、4、8。选择规则为原始序号 `% COUNT === INDEX`，INDEX 零基。普通每片 2 项，全速每片 1 项，完整分配见 [protocol-results.json](protocol-results.json)。

新分片总控逐项启动原脚本，将子进程的 MOMO_QA_SHARD_INDEX/COUNT 移除，并设置已有的 P13_CONTINUOUS_CHILD=1、CASE=1、FIXTURE 和 COLORS，因此每个子进程运行原来的一项完整检查，不会递归回全量总控。每个子进程在分片目录下有自己的 `case-名称-颜色` 缓存、TEMP、输出及 SVG 审计缓存；继承本片 QA 端口。准备和打包每片/子进程执行，代价是少量启动开销，换来无共享生成文件。

每片的 `case-results.json` 使用 `qihang/auto` 等 id，原始质量失败仍写 failed、进程仍退出 1；不在测试里把预期失败改为通过。另写 `after-real-results.json`，包含原 rows/failures、原始子进程退出码、信号/异常和本片 index/count/caseIds。部分报告验证严格检查本片集合、SVG 审计完成、case-results 对应状态、失败门与退出码一致。

**原分类器在全部分片合并后执行。** 合并验证全片编号、原 20 项覆盖与子进程结果，再将逐用例退出码按原来的五个夹具归并，调用未修改的 classifyContinuous。未知质量门也保留完整矩阵诊断并交原分类器判 failed；只在缺报告、崩溃、超时、坏协议等情况下提前失败。预期失败仍要求每个组的失败门集合与 continuousKnownFailures **完全一致**，不是仅凭 case id 放行。

驱动将完整报告与 case-results 两个文件的哈希都纳入复用检查，完整报告丢失/变化会重跑；每次实际执行先清理旧报告，避免迟到/过期报告冒充本次结果。专用协议源码参与该测试的指纹，合并指纹包含所有片的详细报告哈希。

## 单片实测

只运行了 **INDEX=9、COUNT=20**，用例为 `vertical/2`，对应驱动显示名 `#shard-10-of-20`。QA_PORT=1630，TEMP/TMP/TMPDIR、CACHE/OUT/EVIDENCE 都位于本工作区 `work/build-cache/p14-r3d`。

| 项目 | 结果 |
| --- | --- |
| 命令 | `node scripts/test-vector-continuous-gradient-real.mjs`，环境为 INDEX=9 / COUNT=20 |
| 退出码 | **0** |
| 总墙钟（含父子进程启动） | **31,173ms（31.173 秒）** |
| 子进程墙钟 | 30,247ms |
| 原用例算法与指标段 wallMs | 27,358.2617ms |
| case-results | 1 项，`vertical/2: passed` |
| 原质量门 / SVG 审计 | 全部 true / audit.ok=true |
| 假边 / 窄带 | 0 / 0 |

原始结果见 [case-results.json](case-results.json)、[after-real-results.json](after-real-results.json)、[运行记录](single-shard-run.json)、[日志](single-shard.log)。这张图和历史记录不一定处于相同机器负载，不能把历史 40.059 秒与本次 31.173 秒的差值归因于算法提速；业务算法未改。

复现环境（在本工作区根目录，不启动其他分片）：

```powershell
$qa=Join-Path (Get-Location) 'work/build-cache/p14-r3d'
New-Item -ItemType Directory -Force -Path $qa | Out-Null
$env:TEMP=$qa; $env:TMP=$qa; $env:TMPDIR=$qa
$env:MOMO_QA_PORT='1630'
$env:MOMO_QA_NODE_MODULES='C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules'
$env:MOMO_QA_CACHE=Join-Path $qa 'real-shard-9'
$env:MOMO_QA_OUT=$env:MOMO_QA_CACHE; $env:MOMO_QA_EVIDENCE=$env:MOMO_QA_CACHE
$env:MOMO_QA_SHARD_INDEX='9'; $env:MOMO_QA_SHARD_COUNT='20'
node scripts/test-vector-continuous-gradient-real.mjs
```

实跑后仅完善完整合并对未知质量门的诊断，单片执行体和部分报告分类函数未改；保存的真实分片结果已用最终版本复验为 passed，没有再跑第二个真实分片。

## 各档预计墙钟

按本工作区留存的 `docs/qa/p13/p13-vgrad2/after-real-results.json` 的 20 项 wallMs 原样相加，共 **1,622,362.2789ms**。没有按本次单片结果缩放其他样本，也没有运行其他真实分片。下表只模拟**此测试单独运行、四/六个浏览器槽持续可用**；忽略启动、准备、SVG 审计及其他测试的资源竞争，不能充当全套实测值。

| 档位 | 分片数 / 每片用例 | 浏览器槽 | 历史最长片 | 首次等估时排序预计墙钟 | 有分片耗时后最长优先预计墙钟 |
| --- | --- | --- | --- | --- | --- |
| 普通 | 10 / 2 | 4 | 247.450秒 | 470.041秒（7分50秒） | 443.167秒（7分23秒） |
| 全速 | 20 / 1 | 6 | 207.391秒 | 335.021秒（5分35秒） | 290.872秒（4分51秒） |

首次驱动没有各片历史时，各片的初始估时相同，按实际名称顺序补位；产生分片耗时缓存后才会按各片实测值最长优先。模型和逐片分配见 [estimates.json](estimates.json)。完整矩阵、全部片耗时及约 3 分钟目标由 Claude 在主仓验证；目前不能证明全部片 ≤180 秒。

## 验证、范围与交接

| 检查 | 退出码 / 结果 |
| --- | --- |
| `node docs/qa/p14/r3d/protocol-check.mjs` | **0**；两档 20 项并集/唯一性、与原分类器逐项一致、缺片/重复片/缺报告、退出码/状态不一致、未知门/门集合变化、崩溃/超时、历史失败全修复 |
| 合成驱动接线 | 同上；两个合成 Node 进程只重放报告，验证完整矩阵 expected-failure、正常缓存命中、详细报告被改后重跑、未知门返回完整 failed 矩阵，不执行真实算法 |
| 四个改动脚本 `node --check` | **0** |
| 原无分片执行体原始字节比较 | **0**；包含全部原断言和换行，完全一致 |
| 策略比对 / 分片计划 | **0**；只增本测试条目，普通 10 / 全速 20 |
| `git diff --check` 与修改范围 | **0**；相对输入树核对 1,922 个文件，896 个产品文件未变 |
| 真实单片 | **0**，31.173 秒，已写结果 |

协议测试使用历史 20 组报告作为分类对照；旧留存文件早于窄带门，协议桩补了一个窄带通过值，**只用于验证合并机制**。它不充当真实窄带质量证据；本次唯一真实片由未改动的原算法实际计算并通过了该门。合成中的故意失败和红灯用例不属于真实矩阵验收结果。

没有跑其余真实分片、真实完整合并或整套回归，没有运行 Rust/GPU/Python、收费模型、MOMO 桌面或安装依赖。证据汇总见 [summary.json](summary.json)。

**主仓整合项（静态发现，未运行旧自测）：** `scripts/test-p13-integ-driver.mjs:15` 仍按未展开的原文件名检查清单；`scripts/test-p14-integ-runner.mjs:277` 仍断言所有真实分片关闭。启用 R3b–R3d 后这些 R3a 阶段断言须由主仓同步适配。本轮按要求没有修改其他测试，也没有把旧自测记为通过。

## 清理

证据已归档，本目录约 0.05MiB。清理前验证所有目标绝对路径都在本轮 `work/build-cache/p14-r3d` 内、0 个链接点，源码没有引用该临时目录；共享 node_modules 一级条目数为 26。

**自动审批拒绝了 Remove-Item 清理命令，返回 `blocked by policy`，没有更细原因。CreateProcess 阶段失败，整条命令未执行；已停止清理，没有换工具、命令或权限绕过。** 临时文件 2,649,524 字节（约 2.53MiB）保留，释放 0 字节。见 [预检](cleanup-preflight.json) 与 [结果](cleanup-result.json)。
