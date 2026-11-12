# P19 goalrun 上下文测试对接

本次仅修改 `scripts/test-agent-goal-context-budget.mjs` 和 `scripts/test-agent-goal-context-size.mjs`，没有修改生产代码、策略文件或历史真实账本夹具。证据汇总为 `summary.json`；红绿原日志位于 `work/build-cache/p19-goalrun/context-retest/`。

| 命令 | 修前 | 修后 |
| --- | --- | --- |
| `node scripts/test-agent-goal-context-budget.mjs` | 退出 1；7 通过 / 2 失败 | 退出 0；9 通过 / 0 失败 |
| `node scripts/test-agent-goal-context-size.mjs` | 退出 1；14 通过 / 1 失败 | 退出 0；15 通过 / 0 失败 |

逐项变动理由：

- 新生产门要求 `derived-upscale` 通过。旧真实账本只含当时的尺寸检查，缺少这项新证明，因此当前规则拒绝其放大候选是正确行为。size 原第 241 行是“派生候选数量必须为 2”，不是模型调用次数断言。两项测试均先新增断言，证明原记录在当前门下确实不可交付；再仅在需要检验当前压缩、警告或三分区交付的独立 run 克隆中，显式提供 849×849 源尺寸及原记录已有的 3840×3840 输出尺寸，用生产 `agentDerivedOutputChecks` 计算新检查。检查通过之后，仍要求原全部身份、来源及必需门有效。该输入是离线测试投影，不能当成历史真实运行经过新门或实际读图补验。
- size 原候选数量 2、完整警告内容、来源指纹和原账本不变等断言全部保留；仅补新的前置证明，并将用例名称标明为当前规则投影。budget 保留 61890 字构造、三区准确命名、无其他分区、同源 complete 及归档全部断言，额外断言原历史夹具对象始终逐字保持。
- budget 的真实 Host 隔离能力模块补充 `getCapability` 导出，按 ID 在测试已从生产注册表取得的目录中查询，不接受模型声明的 risk。原执行端口仍拒绝所有其他能力调用；未改生产权限判定。

60000 字上限与 60000/60001 边界断言未改；原 schema、纠错反馈、要求与正文无损展开、预算、篡改拒绝断言均保留。32 篇正文的真实 Host 离线测试完整读取 8000+1000 字，3 次请求分别为 54621、59205、52669 字，随后完成并通过持久归档核验。没有真实网络、模型或资产文件读取，没有监听端口。

`git diff --check -- scripts/test-agent-goal-context-budget.mjs scripts/test-agent-goal-context-size.mjs` 退出 0。TEMP/TMP/TMPDIR 均指向本工作区 G 盘 `work/build-cache/p19-goalrun/context-retest`。
