# P19 media：旧 Host 隔离边界复验

只改四个测试文件的边界桩，每个增加一条 `./derivedNodeHost` 显式拒绝调用的端口及一行说明。断言、门槛和测试本体不改；工作副本保持 CRLF。

`goalLifecycleHost.inspectDerivedMedia` 新增动态加载 `readAgentNewDerivedFacts`，供音频、配音和人工编辑产物检查使用。这组原有图片 Host 测试不执行该端口，原有边界却会将它的全部原生执行依赖打入隔离包，造成 `sniffExt`、`mimeFromExt` 等数十项缺导出。仿照已有 `derivedVideo` 检查边界，新增桩若被意外调用会立即抛错，没有伪造文件或质量通过。

| 修改文件 | 修改原因 |
| --- | --- |
| `scripts/test-agent-comfy-availability-guard.mjs` | Comfy 可达性与原图片返工 Host 不执行音频/人工编辑文件检查，明确隔离该原生端口。 |
| `scripts/test-agent-goal-layout-coverage.mjs` | 原图片、复用与排版覆盖 Host 不执行该媒体检查，保留原布局与文件检查算法。 |
| `scripts/test-agent-goal-lifecycle-host.mjs` | 图片生命周期 Host 不执行新增媒体检查；恢复测试复用这份原夹具。 |
| `scripts/test-agent-goal-layout-source-scope.mjs` | 恢复原 Host 打包边界，使测试重新到达原有历史夹具读取。 |

`test-agent-recovery-known-terminal.mjs` 没有修改，它截取并复用 `test-agent-goal-lifecycle-host.mjs` 的夹具，因此自动继承上述明确边界。

运行命令（full，10/6 并发，QA 端口 2110–2119，全部临时文件在本工作区 G 盘）：

```text
node scripts/run-p13-integ.mjs --family=agent --skip-build --no-cache test-agent-comfy-availability-guard.mjs test-agent-goal-layout-coverage.mjs test-agent-goal-lifecycle-host.mjs test-agent-recovery-known-terminal.mjs test-agent-goal-layout-source-scope.mjs
```

| 测试 | 退出码 | 结果 |
| --- | ---: | --- |
| `test-agent-comfy-availability-guard.mjs` | 0 | 通过 |
| `test-agent-goal-layout-coverage.mjs` | 0 | 通过 |
| `test-agent-goal-lifecycle-host.mjs` | 0 | 通过 |
| `test-agent-recovery-known-terminal.mjs` | 0 | 通过 |
| `test-agent-goal-layout-source-scope.mjs` | 1 | 恢复原基线失败：缺少 `work/agent-runs/20261027-autonomy-native-acceptance/run-boot8-rework-result.json`，没有放宽或跳过。 |

驱动退出码 1（4 通过、1 原有缺夹具失败）；耗时 14.5 秒，实际并发 5。`productUnchanged=true`、`oldEvidenceChanges=[]`。`summary.json` 和 `logs/` 保留各项命令、退出码与实际日志。

范围检查退出 0：移除新增两行后，四文件与 Git HEAD 文本相同（仅归一 Git LF 与工作副本 CRLF）；新增桩的意外调用全部拒绝；恢复测试文件未改。`git diff --check` 退出 0。证据见 `scope-check.json`。

没有改生产源码、政策、预期失败登记或其他测试，没有再次执行整家族，也没有发真实模型、ComfyUI 或其他网络请求。
