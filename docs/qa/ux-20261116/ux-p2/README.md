# ux-p2：聚合套件资源泄漏按失败处理

## 改动

- `scripts/qa/test-lifecycle.mjs`：`finishSuite` 默认宽限 10000 ms，`MOMO_QA_SUITE_EXIT_GRACE_MS` 可指定正整数；无效值回退默认。超出 Node 单次计时器上限的值分段等待，避免被 Node 缩成 1 ms。计时器保持 `unref`；宽限后仍存活时先输出失败说明及原有完整诊断，再沿用已有子树清理，并以 `code || 1` 退出。
- `scripts/test-qa-lifecycle.mjs`：以 300 ms 覆盖汇总码 0 和 1 的残留及无残留自然退出；同时检查非零码 2 的保留、诊断内容与顺序、无效值、超大值和短暂正常收尾。未改业务断言。
- 验收用 `work/build-cache/ux-p2/natural-exit.mjs` 只导入并调用 `installSuiteLifecycle()` 和 `finishSuite(0)`。

## 三种场景的实际输出摘录

以下来自最终版 `node scripts/test-qa-lifecycle.mjs`，各子进程宽限为 300 ms；完整日志在 `lifecycle-verified/`。

汇总码 0，有残留：子进程退出码 **1**，耗时 **405 ms**。

```text
LAST_STEP_EXIT=0
聚合套件已完成但 300 ms 后仍有活动资源，按失败处理（退出码 1）
聚合套件已完成，仍有活动资源：{"resources":["PipeWrap","PipeWrap","Timeout"],"handles":[{"type":"Socket","fd":2},{"type":"Socket","fd":1}],"children":[],"processRecords":[{"time":"2026-11-17T17:08:09.827Z","ownerPid":28008,"event":"start","ppid":26068,"command":["C:\\Program Files\\nodejs\\node.exe","G:\\Project\\momo-wt\\ux-l\\work\\build-cache\\ux-p2\\lifecycle-verified\\suite-leak-0.mjs"]}]}
```

汇总码 1，有残留：子进程退出码 **1**，耗时 **407 ms**。

```text
LAST_STEP_EXIT=1
聚合套件已完成但 300 ms 后仍有活动资源，按失败处理（退出码 1）
聚合套件已完成，仍有活动资源：{"resources":["PipeWrap","PipeWrap","Timeout"],"handles":[{"type":"Socket","fd":2},{"type":"Socket","fd":1}],"children":[],"processRecords":[{"time":"2026-11-17T17:08:10.233Z","ownerPid":33416,"event":"start","ppid":26068,"command":["C:\\Program Files\\nodejs\\node.exe","G:\\Project\\momo-wt\\ux-l\\work\\build-cache\\ux-p2\\lifecycle-verified\\suite-leak-1.mjs"]}]}
```

汇总码 0，无残留：子进程退出码 **0**，耗时 **106 ms**；完整输出只有下列一行，没有泄漏说明。

```text
LAST_STEP_EXIT=0
```

另测汇总码 2 且有残留，实际保留退出码 2。

## 验证命令

各命令均显式将 `TEMP`、`TMP`、`TMPDIR` 指向 `G:/Project/momo-wt/ux-l/work/build-cache/ux-p2/tmp`，并将 `MOMO_QA_CACHE`、`MOMO_QA_EVIDENCE` 指向本目录下各自子目录；QA 端口为 2650–2656。耗时为外层进程墙钟时间。默认值及无效值的存活进程实测使用以下命令，分别不设置覆盖值和设置为 `1.5`：

```powershell
node --input-type=module -e "import {installSuiteLifecycle,finishSuite} from './scripts/qa/test-lifecycle.mjs'; installSuiteLifecycle(); setInterval(()=>{},1000); await finishSuite(0);"
```

| 命令或场景 | 退出码 | 耗时 | 结果 |
| --- | ---: | ---: | --- |
| `node scripts/test-qa-lifecycle.mjs`（最终版） | 0 | 5074 ms | 通过；见 `lifecycle-verified-command.log` |
| `node scripts/test-qa-vite-close.mjs` | 0 | 1476 ms | 通过；见 `vite-close-command.log` |
| `node --check scripts/qa/test-lifecycle.mjs` | 0 | 110 ms | 通过 |
| `node --check scripts/test-qa-lifecycle.mjs`（最终版） | 0 | 115 ms | 通过 |
| `node work/build-cache/ux-p2/natural-exit.mjs` | 0 | 136 ms | 无输出，自然退出，远低于 10 秒 |
| 默认宽限实测：不设置覆盖值，运行 `installSuiteLifecycle()`、保留 `setInterval` 并调用 `finishSuite(0)` | 1 | 10196 ms | 预期失败；日志写明 10000 ms 并列出活动资源，见 `default-grace-command.log` |
| 无效宽限实测：覆盖值设为 `1.5`，运行上面的同一命令 | 1 | 10162 ms | 预期失败；日志写明回退至 10000 ms，见 `invalid-default-command.log` |
| 先写测试后的旧实现验证：`node scripts/test-qa-lifecycle.mjs` | 1 | 3024 ms | 预期失败：汇总码 0 有残留时实际仍是 0；见 `lifecycle-red-command.log` |
| 实现后的首次测试：`node scripts/test-qa-lifecycle.mjs` | 0 | 5631 ms | 通过；见 `lifecycle-command.log` |
| 中间版额外子进程探针：`node scripts/test-qa-lifecycle.mjs` | 0 | 5688 ms | 外层当时只检查了子进程消失，错误打印了“通过”；清理命令实际上失败，见下方限制。该探针未保留在最终测试中。 |
| 前两次 `node --check scripts/test-qa-lifecycle.mjs` | 0、0 | 100、99 ms | 均通过；最终版结果见上方 |

## 限制与未执行项

- 额外的存活子进程探针中，原有 `killOwned` 调用 `taskkill.exe /T /F` 两次均返回状态 1，输出报告清理失败，stderr 因编码显示乱码，对应“拒绝访问”。原始输出在 `lifecycle-final/suite-owned-child.log`，进程记录在 `lifecycle-final/qa-processes/`。之后查询 PID 29548 已不存在，但无法据此确认由哪一机制使其退出，**不能声称本环境的强制子树清理已验证成功**。该清理实现为 ux-p 原有代码，本轮未更改，也未尝试绕过拒绝。
- 本轮界面无变化，因此不涉及三主题或窄窗口截图；不涉及旧画布和节点数据格式。
- 按任务要求未运行整套回归、未提交或推送，也未启动用户应用。
