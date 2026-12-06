**完整命令与分项补验。** 506 个入口最终按完整用例范围退出 0。另 5 个保留了首轮结果，并用脚本内建的选项复验失败子项。下表逐次列出实际参数与退出码，机器清单保存逐次日志。[分轮子项记录](other-runs/aggregates.json)

| 聚合入口 | 初次全量 | 随后复验 | 最终覆盖 |
| --- | --- | --- | --- |
| `test-canvas-subscription-regressions` | 88 过、1 败、3 项由脚本内建规则标记未执行，退出 1 | 独占端口，`--retry-failures`，退出 0 | 聚合账本 89 过、0 败、3 项未执行。`test-agent-design-delivery-lifecycle`、`test-agent-goal-decision-abandon`、`test-agent-run-feed-delivery-view` 均另以完整命令退出 0。 |
| `test-p13-perf-suite` | 11/15，退出 1 | 指定首轮失败的 4 项，3/4，退出 1；补齐最后一项真实资源后单项 1/1，退出 0 | 原 15 项均有通过记录。 |
| `test-parts-p6b-suite` | 6/8，退出 1 | 补验 `detect` 后累计 7/8，聚合退出 1；补验 `screenshot` 后累计 8/8，退出 0 | 8/8。 |
| `test-parts-p6c-suite` | 两次完整命令均 10/11，退出 1 | 定向 `poster-psd`，1/1，退出 0 | 原 11 项均有通过记录。 |
| `test-parts-selection-regressions` | 5/6，退出 1 | 定向 `parts-box-lock`，退出 0 | 合并账本 6/6。 |

初跑暴露的历史输入、旧脚本写死的缓存位置与嵌套浏览器端口均保留在逐次日志中。本轮从缺省位置读取的 165 个历史输入均通过 SHA-256 和大小核验。41 个会重设子进程临时目录的 Agent 脚本用固定三项临时变量的环境补验，均退出 0。主线程计时门最后通过原入口独立执行，最长等待 173 ms（上限 200），单图接收 146.9 ms（上限 300）。[历史夹具复核](fixtures/verified-mirror.json) · [旧轮漏测证据](fixtures/ux-q-history.json) · [主线程实测](scan/single-timing-final/evidence/main-thread-after.json) · [Agent 组完整历史](scan/agent-results.json) · [其他入口完整历史](other-runs/results.json)

本轮还逐个执行了 `node --check scripts/test-agent-arrange-precondition.mjs`、`node --check scripts/test-agent-goal-decision-abandon.mjs` 和 `node --check scripts/test-agent-local-execution-scope.mjs`，退出码均为 0。将旧版与修复后七组输入按模拟请求次数、持久化状态轨迹和原始拒因比对，逐组一致。

临时测试视图中五个目录联接的 `Remove-Item` 清理被自动执行审批拒绝，返回 `blocked by policy`。五个联接保留在 `scan/phase-d/test-agent-multi-preset/project-view/`，该项目视图已排除在其余清理范围外。[路径与处置记录](scan/cleanup.md)

另对 70 个已经按绝对路径及重解析点核过范围的构建和缓存目录执行清理，自动审批同样在启动进程前返回 `blocked by policy`，没有进程退出码。只读复核确认共 974,561,196 字节仍保留，释放量为 0。历史夹具与证据另行保留。[候选目录](probes/cache-inventory.json) · [清理结果](probes/cache-cleanup-status.json)
