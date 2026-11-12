# P19 media：三个旧测试的新增媒体边界

只修改本组允许的三个测试文件；生产代码、断言、门槛、超时与回归登记均未修改，工作副本保持 CRLF。

| 文件 | 根因与修复 |
| --- | --- |
| `scripts/test-agent-goal-correction-segment.mjs` | 原停止决定测试的 `goalSupervisorHost` 新增动态人工操作入口，未隔离时加载 `uiStore`，继而要求原 `runControl` 桩没有的 `useRunTasks` 等导出。为 `manualMedia.prepareAgentManualMediaQuestion` 和 `acceptAgentManualMediaAnswer` 添加明确抛错桩，未向 `runControl` 填假状态。 |
| `scripts/test-agent-goal-decision-abandon.mjs` | 边界清单只从静态 import 收集，新增的动态 `manualMedia` 未被声明。仅将两个人工操作函数登记到既有边界 Map，继续使用原有默认抛错实现。 |
| `scripts/test-agent-local-execution-scope.mjs` | 原 runner 函数经 AST 提取后在 `agentRuntime` 目录打包，函数内部的 `./agentRuntime/manualMedia` 相对路径失效。只为两个已知 manualMedia 路径提供明确拒绝调用的检查/采用边界；同一严格 runner 表新增 `audioGen/videoDub` 直接函数引用，队列夹具同时补两个拒绝调用的环境绑定，原 Comfy 执行计数函数不变。 |

前置复现命令仅选择这三项：

```text
node scripts/run-p13-integ.mjs --family=agent --bundle-check test-agent-goal-correction-segment.mjs test-agent-goal-decision-abandon.mjs test-agent-local-execution-scope.mjs
```

修改前退出 1（0 passed / 3 failed）；修改后相同命令退出 0（3 passed / 0 failed / 0 unsupported / 1 partial）。`correction-segment` 和 `decision-abandon` 各检查一个打包入口，均无静态覆盖限制；`local-execution-scope` 实际检查三个入口，但其余动态初始化仍有原来的静态还原限制（`mocks` 后写、`loopNodes` 运行期赋值），所以本项属于部分覆盖，不能视为全部业务断言通过。原始报告见 `bundle-before.json`、`bundle-after.json`。

实际执行命令：

```text
node scripts/run-p13-integ.mjs --family=agent --skip-build --no-cache test-agent-goal-correction-segment.mjs test-agent-goal-decision-abandon.mjs test-agent-local-execution-scope.mjs
```

| 测试 | 执行退出码 | 原有环境限制 |
| --- | ---: | --- |
| `test-agent-goal-correction-segment.mjs` | 1 | 缺少 `work/agent-runs/20261102-m1-resume/fixtures/m1-correction-limit-20261103.json`。 |
| `test-agent-goal-decision-abandon.mjs` | 1 | 缺少 `work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run8-decision-cancel.json`。 |
| `test-agent-local-execution-scope.mjs` | 1 | 缺少 `work/agent-runs/20261028-backlog-completion/m1/native/inspect-m1.mjs`。 |

实际执行驱动退出 1（0 通过、3 原缺夹具失败），没有跳过、替代或伪造历史夹具。日志与逐项命令在 `logs/` 和 `summary.json`。仅本三项运行；full 模式，QA 范围 2110–2119；bundle-check 没有监听端口。缓存、TEMP/TMP/TMPDIR 全在本工作区 `work/build-cache/p19-media/bundle-stubs-a/`，没有重新构建。

范围复核退出 0：三个文件原有 65 / 70 / 107 条 `assert` 调用及其参数逐字相同，CRLF 保持；新增停止态人工边界的意外调用会抛错。`git diff --check` 退出 0。见 `scope-check.json`。没有模型、网络、MOMO 或其他原生连接。
