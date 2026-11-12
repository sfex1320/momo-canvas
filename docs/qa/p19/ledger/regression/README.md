# P19 ledger 家族回归证据

本目录只记录当前工作区中的离线测试；没有启动 MOMO、读取用户 AppData、调用模型或修改依赖。测试脚本的业务源码均限定当前工作区；提供的 node_modules 只读链接复用。未改驱动、预期失败登记或任何既有断言。

## 执行方式

两家族分别运行：

`node scripts/run-p13-integ.mjs --family=agent --skip-build --no-cache --full`

`node scripts/run-p13-integ.mjs --family=board --skip-build --no-cache --full`

基线与第一轮诊断使用 QA 1970–1979、全速 jobs=10 / browserJobs=6（当时仅分配10个端口，驱动要求端口数不少于并发数）。最终冻结版与单项复核独占1960–1979，MOMO_QA_PORT/START=1960、END=1979、JOBS=12、BROWSER_JOBS=6。TEMP/TMP/TMPDIR、缓存和每项 MOMO_QA_EVIDENCE 均在当前工作区 G 盘目录。两家族不依赖生产构建，构建由根端独立执行；这里显式 skip-build 避免重复。

## 基线 948e1d76

从本工作区 Git 对象读取 src/scripts/docs/public/skills/integrations/models/tools/uxp-bridge 和根配置，提取到本工作区内的受限快照；复制本工作区提供的只读 Agent 夹具。没有读取其它项目源码。快照选择、字节数、归档 SHA256 见 baseline-snapshot.json，源码与环境摘要见 baseline-agent.json / baseline-board.json。

| 家族 | 数量 | passed | expected-failure | failed | not-run | 家族退出码 | 耗时 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| agent | 252 | 170 | 8 | 74 | 0 | 1 | 373.025 秒 |
| board | 6 | 6 | 0 | 0 | 0 | 0 | 5.455 秒 |

74 项失败中71项包含缺失的旧 work/agent-runs 或历史证据夹具；没有制造替代夹具或从主仓补齐。另三项为 reused-asset-delivery 需要真实原生配置脱敏快照、video-duration-update 在缺夹具后把 URL 交给 path.resolve、dev-checkpoint 在深层快照目录中 Git Filename too long。dev-checkpoint 的短目录补跑被 EPERM/Access denied 拦在建目录阶段，未启动测试、未换工具或权限模式绕过。逐项原因与日志见 baseline-causes.json / baseline-limitations.json / baseline-agent-*.log。

早期有一轮快照漏选 tracked skills/integrations，已中止并用补齐后的快照重跑上述全部家族；该无效轮不计入基线。

## 三个既有脚本的路径适配

- test-agent-script-narrative-review.mjs：生成片段中的 fingerprint.ts 改为已有 main（process.cwd）路径，1行。
- test-agent-video-context-group-batch.mjs：动态 host 的 createRequire / nodePaths 改为已有 MAIN 路径，2行。
- test-board-passive-measurement-persistence.mjs：main 改由 process.cwd 解析，1行。

四行均只替换路径表达式，保留原换行和全部断言；三项 node --check 均退出0。详情见 path-adaptations.json。原 deps-hook 只采集 root 内依赖，不能把它的报告外推为完整文件系统审计；本轮没有加入会改变测试行为的 FS monkeypatch。

## 第一轮依赖诊断

round1-mixed-* 保留新增依赖接入时的完整结果：agent 157 passed / 7 expected-failure / 90 failed，退出1；board 8/8 passed，退出0。相对基线新增16项见 initial-new-failures.json。

这轮 agent 运行中修改过 src，productUnchanged=false；p18-g2-ui 日志也记录了 HMR 重载，不能作为最终冻结版验收依据。另三个 exit124 按真实超时保留：initial-manual-video、ordered-image-text-group、group-reference-turn-guard。即使部分脚本在超时后输出了全部断言成功，也没有改记通过；驱动终止子进程被拒后等待其实际退出，没有使用其它方式绕过。

## 最终冻结版与单项复核

| 执行 | passed | expected-failure | failed | cached/not-run | 实际退出码 | 驱动耗时 |
| --- | ---: | ---: | ---: | --- | ---: | ---: |
| agent 全家族（254项） | 171 | 8 | 75 | 0 / 0 | 1 | 608.503秒 |
| board 全家族（8项） | 8 | 0 | 0 | 0 / 0 | 0 | 29.078秒 |
| p18-g2-ui 原夹具单项复核 | 0 | 0 | 1 | 0 / 0 | 1 | 54.361秒 |
| p18-g2-ui 夹具初始化适配后 | 1 | 0 | 0 | 0 / 0 | 0 | 29.407秒 |

最终两个全家族均 productUnchanged=true、旧证据变化0，四个新增Agent/board专项均通过。原full相比基线新增的唯一失败为 p18-g2-ui：全族中 goto 等待 DOMContentLoaded 超30秒；隔离单项导航成功，但等待成果卡超30秒，pageerror明确为「排版前画布来源已变化」，不能记为单纯负载问题。

唯一修复文件 scripts/qa/agent-p18-g2.tsx：旧夹具只 set loaded=true/activeId/nodes，却未完成真实 board.init()，也没有对应 boards/order 记录。P19先加载画布的正确顺序会覆盖这种不完整注入。现在先在隔离浏览器来源完成真实初始化，再注入与run一致的完整board/meta/order/archived/nodes/edges，并在任务载入前后检查归属。run、任务数据、原UI/三主题/定位/窄窗口/一步undo断言与30秒门槛均未改；新增检查使夹具更严格。精确diff与前后SHA见 p18-fixture-adaptation.patch/json。

修后仅重跑同一leaf：

`node scripts/run-p13-integ.mjs --family=agent test-agent-p18-g2-ui.mjs --skip-build --no-cache --full`

实际leaf退出0、21.710秒；原proof的applies=1、applied/changed/restored/onlyOneUndo全部true，7张截图、三主题、360px检查保留，pageerrors及外部请求均为空。完整src/scripts逐文件SHA对比证明唯一变化是该QA入口；产品SHA始终为 a4a235c32a5acd3b69b9de1d4ea870913f4b05511f11338ad38f5e55dcd5ea7c，测试顶层脚本SHA保持不变。

原全族75fail与失败补跑没有覆盖。raw结果见 final-agent.json / final-board.json / comparison.json；第一次同源码失败复核见 p18-g2-ui-followup.json；修后复核见 p18-g2-ui-fixture-fixed.json / final-verification.json。合并最新逐项视图见 latest-verification-comparison.json：agent 172 passed / 8 expected-failure / 74基线失败，board 8/8 passed，未解决新增失败0；这是逐项复核视图，不冒称原full命令退出0。

## 缓存保留与后续清理名单

根端删除曾被执行策略 blocked by policy 拒绝；本worker未执行删除，也没有换工具或权限模式绕过。测量时 work/build-cache/p19-ledger 共1,498,595,276字节，其中本worker regression 目录1,442,687,100字节、23,271文件；全部安全保留在G盘，释放字节0。QA证据当时10,225,448字节，低于20MiB限制；新增本统计JSON/说明只增加少量文字。

后续允许清理时可核对的候选仅为 work/build-cache/p19-ledger/regression（本轮基线源码快照、编译/浏览器缓存、原始driver记录和运行helper）。其中 baseline/node_modules 是指向本workspace node_modules 的junction，需先核实仅处理链接本身；当前未执行任何处理。保留 docs/qa/p19/ledger、workspace原node_modules（前后顶层27条）及 work/build-cache/agent-native-fixtures。实际字节数、链接和前置核对条件见 cache-retained.json；它是清单，不是本轮执行删除的指令。

唯一fixture适配后另跑了该leaf的静态预检（`--family=agent test-agent-p18-g2-ui.mjs --bundle-check --skip-build --no-cache --full`）：1 passed、0 failed、0 unsupported、0 partial，退出0，4.423秒。独立摘要见 p18-g2-ui-bundle-check.json；未重跑全族、TSC或构建，产品src保持不变。
