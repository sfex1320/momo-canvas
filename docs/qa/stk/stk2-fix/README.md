# stk2-fix：合并后两项测试失败修复

- 工作区：`G:/Project/momo-wt/stk2-fix`；基线：`d15d4b07`。
- 仅修改 `src/modules/agent/AgentRunFeed.tsx` 和 `scripts/test-agent-local-execution-scope.mjs`；未改断言、回归策略或项目指令。未提交、未推送、未调用外部编码服务。
- 所有本轮构建、缓存及临时文件均在 `work/build-cache/stk2-fix`，QA 端口为 `3120–3139`；同一时间仅运行一个回归驱动。

## 根因与修复

### 本地执行范围测试：AST 抽取宿主缺少纯函数

A2 在 Runtime 规划循环调用了 `agentGoalCanvasTasks`，本测试的 `loopNames` 未提供该函数。将它接入原 `plan.ts` 的真实导出，同时导出 `planningPolicy.ts`，将同一循环错误路径读取的 `agentPlanningRequestError`、`agentPlanningInterruption`、`agentPlanningRejection` 接入真实实现，避免异常被宿主的未定义引用覆盖。原执行边界隔离方式与断言全部保持。

本工作区缺少 `work/agent-runs/20261028-backlog-completion/m1/native/inspect-m1.mjs`，完整测试在读取历史夹具时即退出，尚未验证正常本地 Comfy 计划的 accepted 断言。独立检查直接复用本测试的真实 `bundle()`、`compileFunction()`、规划循环 AST 与白名单，验证打包、抽取和四个纯函数的实际导出均通过；没有伪造或补造历史夹具，没有网络或模型调用。检查脚本和结果保存在本目录的 `check-local-scope-ast.mjs`、`results.json`。

### 交付生命周期：产品状态守卫回退

真实夹具中的 run 为 `succeeded`，模型已完成，但 v2 交付仍是 `needs_review`。`agentDesignDeliveryPending()` 本身也要求 run 为 `succeeded`。A2 在 `proceedCurrent()` 开头新增的状态守卫却无条件拦截 `succeeded`，使页面显示可用的“继续交付”，点击后立即返回。

诊断确认挂起发生在 `start()` 等待启动信号时：`q.signal` 尚未设置，CPU 交付函数根本没有进入；并非 `q.release()` 后复核回调未结束，也与 `layoutInstruction` 字段迁移无关。原版复现退出码 13；修复仅让 `succeeded` 且确有待交付的任务通过守卫，普通已完成任务、取消、执行中、待确认问题及调用上限待批仍由原检查拦截。原生命周期三项断言全部通过：自身发布卸载不取消、切画布取消、切对话取消。

界面无变化：修复已有“继续交付”按钮的失效行为。

## 验证

```powershell
$taskTemp = Join-Path (Get-Location) 'work/build-cache/stk2-fix'
$env:TEMP = $env:TMP = $env:TMPDIR = $taskTemp
$env:MOMO_QA_PORT = '3120'
$env:MOMO_QA_PORT_END = '3139'
$env:MOMO_QA_CACHE = $env:MOMO_QA_EVIDENCE = Join-Path $taskTemp 'integ'
$env:MOMO_QA_RESULTS_CACHE = Join-Path $taskTemp 'integ-cache/results.json'
$env:npm_config_cache = Join-Path $taskTemp 'npm-cache'
node scripts/run-p13-integ.mjs --normal test-agent-design-delivery-lifecycle.mjs test-agent-local-execution-scope.mjs test-agent-planning-output-boundary.mjs test-agent-design-variant-rework.mjs test-agent-design-validation-rules.mjs test-agent-rework.mjs test-agent-rework-cas.mjs test-agent-prompt-hygiene.mjs
npx tsc --noEmit
```

先运行同组 `--estimate`，随后完整执行以上命令。8 项目标测试中 6 项通过、2 项缺夹具：

| 测试 | 结果 |
| --- | --- |
| `test-agent-design-delivery-lifecycle.mjs` | 通过，3/3 |
| `test-agent-local-execution-scope.mjs` | 缺 `20261028-backlog-completion/m1/native/inspect-m1.mjs`，退出 1；另行打包/AST 抽取通过 |
| `test-agent-planning-output-boundary.mjs` | 通过 |
| `test-agent-design-variant-rework.mjs` | 缺 `work/agent-runs/20261025-design-conversation/native-scope-fixed/actual-result.json`，退出 1；此前两条范围解析检查通过 |
| `test-agent-design-validation-rules.mjs` | 通过 |
| `test-agent-rework.mjs` | 通过 |
| `test-agent-rework-cas.mjs` | 通过 |
| `test-agent-prompt-hygiene.mjs` | 通过 |

驱动自动附带 7 项链路冒烟和 tsc/build，总计 **13 通过、4 失败、0 未执行、0 缓存命中**，退出 1，用时 209.7 秒。除上述两项缺夹具外，附带失败为：

- `test-p13-integration-runtime.mjs`：缺 `work/build-cache/parts-fixtures/real-20261106/job.fixture.json`。
- `test-vector-parts-vision-runtime.mjs`：页面报 `InvalidStateError: The source image could not be decoded.`，随后等待 `[data-vr-run]` 超过 120 秒；超时保留为失败，未扩展修改。

驱动内 tsc/build 均通过；随后独立运行 `npx tsc --noEmit`，退出 0（仅 npm 继承的 `store-dir` 环境配置弃用提示）。`git diff --check` 通过。

原始命令输出、基线复现与诊断记录汇入本目录 `tests.log`，精简汇总和源码 SHA-256 写入 `results.json`。缺历史夹具的两项目标测试须回主仓补跑，不将本轮打包验证当作完整通过。

## 本轮缓存清理

已确认 `work`、`work/build-cache`、`work/build-cache/stk2-fix` 均为当前工作区内普通目录，递归枚举未发现链接点，共享 `node_modules` 顶层条目为 27。证据保存后尝试用原生 PowerShell 删除本轮临时目录；自动审批策略在进程启动前拒绝该操作，工具仅返回 `blocked by policy`，未提供具体原因。没有换命令、工具或权限模式重试；临时目录完整保留，未删除任何缓存或夹具，未释放磁盘空间。
