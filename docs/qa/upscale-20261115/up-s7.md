# up-s7：5 项新增失败收尾

工作区：`G:/Project/momo-wt/rust-1`。保留进入任务时已有的 up-s1～up-s6 未提交改动；本任务只修改下表 5 个测试文件，未修改 `src/` 或 Rust。未提交、推送、调用外部编码服务、付费媒体服务或启动用户软件。

## 逐项根因、归类和改动

| 测试文件 | 根因与归类 | 改动及依据 |
| --- | --- | --- |
| `scripts/test-codex-strict-required.mjs` | **测试预期过期**。严格 schema 新增 `skinTexture`、`skinTextureStrength`，手写传输夹具仍只有旧键，target/factor 两分支的完整键列表比较均失败。 | 在两分支与离线 Codex 对话传输夹具中补齐可选 null；仍断言完整键集一致、还原后与原计划相等、本地校验通过。新增 VOSR 实值（包括合法强度 0）严格往返及 local/vector/model 拒绝皮肤参数断言。未删除原断言。 |
| `scripts/test-agent-paid-enhance-chain.mjs` | **测试夹具/依赖注入过期，非产品问题**。第 55 行首个 `0 !== 1` 是 `q.generateCalls`：绘画生成函数替身 `q.generate` 的调用次数。AST 抽取的 `runEnhanceLocal` 丢失 import，执行环境又没有新增的 `isEnhanceEngineRetired`，所以在模型调用前抛 `ReferenceError`，调度记录为 unknown/needs_review，调用次数仍为 0。 | 将 `src/core/types.ts` 的**真实纯函数**导出到测试 API，再通过既有 `runnerEnv={...api,...}` 注入；未用恒假桩绕过下架判断。生产 `runner.ts` 已正确 import 该函数，不需改产品。原 189 条断言全部通过：直接模型重绘、模型后接免费本地放大、明确拒绝、未知结果防重、错误张数、最终尺寸错误六种场景；每种均只调用一次模型替身，费用/账本/来源/质量门仍核验。调用计数断言新增任务上下文以便下次定位。 |
| `scripts/test-agent-derived-runner.mjs` | **测试预期过期**。以已下架的图片 `seedvr` 测试运行后未知结果，被当前参数校验提前正确拒绝。 | 改用 `vosr` 测试同一提交→执行→unknown 链路，并核验提交和执行各一次。另测旧 seedvr 图片节点重新执行时中文明确拒绝，`policy.submitted=false`、执行/入库调用为零，旧节点参数及成品不变。 |
| `scripts/test-agent-derived-plan.mjs` | **测试预期过期**。可用图片方式和资源检查仍把 seedvr 当成新任务入口。 | 正向方式改为 local/vector/vosr/model；VOSR 保留未核实、离线、队列忙、可用四条资源路径。新增 seedvr 图片的规划拒绝、绕过结构校验后资源层拒绝（本机可用/不可用均拒绝）、拒绝后画布节点/连线不变。另用真实视频来源证明 SeedVR2 视频规划仍可用，离线仍拒绝。 |
| `scripts/test-local-mcp-runtime.mjs` | **测试预期过期**。连接指令旧断言要求包含 seedvr 图片方式，当前产品已按清单过滤。 | 精确断言图片可用免费方式为 local/vosr/vector/hybrid，禁止宣传 seedvr；仍核验付费手动运行限制、MCP 工具说明，并明确保留 videoEnhance 与 ComfyUI/SeedVR2 视频说明。 |

付费问题的诊断证据：`logs/agent-paid-enhance-chain-diagnostic.log`，其中保存了 `error: "isEnhanceEngineRetired is not defined"` 和生成调用次数为 0。修复后六场景证据：`agent-paid-enhance-chain/evidence/summary.json`，真实模型、真实外部网络、真实原生命令次数均为 0。

## 验证环境与命令

所有命令在本工作区执行。每个 node 进程设置：

```powershell
$env:TEMP=(Resolve-Path work/build-cache/up-s7/tmp).Path
$env:TMP=$env:TEMP
$env:TMPDIR=$env:TEMP
$env:MOMO_QA_CACHE="work/build-cache/up-s7/<测试名>/cache"
$env:MOMO_QA_EVIDENCE="work/build-cache/up-s7/<测试名>/evidence"
$env:MOMO_QA_PORT="<下表端口>"
node scripts/test-<测试名>.mjs
```

测试自身若覆盖 TEMP，也仅覆盖到上述 G 盘专用 cache。类型检查另设本次进程的 `npm_config_cache` 为 `work/build-cache/up-s7/npm-cache`，未修改全局配置。仅 npm 提示已有环境中的 `store-dir` 将来弃用，不影响 tsc 退出码。

| 实际验证命令 | QA 端口 | 最终结果 | 退出码 | 日志 |
| --- | --- | --- | --- | --- |
| `node scripts/test-codex-strict-required.mjs` | 1600 | 10 项通过，0 失败 | 0 | `logs/codex-strict-required-after.log` |
| `node scripts/test-agent-paid-enhance-chain.mjs` | 未使用监听 | 189 条断言通过 | 0 | `logs/agent-paid-enhance-chain-after.log` |
| `node scripts/test-agent-derived-runner.mjs` | 1601 | 36 项通过 | 0 | `logs/agent-derived-runner-after.log` |
| `node scripts/test-agent-derived-plan.mjs` | 1605 | 53 项通过 | 0 | `logs/agent-derived-plan-after.log` |
| `node scripts/test-local-mcp-runtime.mjs` | 1603 | IPC、配置、连接说明、关闭清理通过 | 0 | `logs/local-mcp-runtime-after.log` |
| `npx tsc --noEmit` | 无 | 通过 | 0 | `logs/tsc.log` |
| `node scripts/test-enhance-engines.mjs` | 1606 | 通过，含旧签名、图片下架、VOSR/皮肤质感、付费模型链及界面隔离检查 | 0 | `logs/enhance-engines-after.log` |
| `node scripts/test-enhance-seedvr.mjs` | 1607 | 28 项通过，真实 ComfyUI 请求 0 | 0 | `logs/enhance-seedvr-after.log` |
| `node scripts/test-local-mcp-processing.mjs` | 1608 | 图片/视频处理、审阅、防重与输入变化保护通过 | 0 | `logs/local-mcp-processing-after.log` |
| `node scripts/test-agent-derived-registry.mjs` | 1609 | 登记表、旧矢量及付费完整快照通过 | 0 | `logs/agent-derived-registry-after.log` |
| `node scripts/test-agent-capability-coverage.mjs` | 1610 | 16 种可运行节点、21 个编辑动作通过 | 0 | `logs/agent-capability-coverage-after.log` |
| `node scripts/test-capability-meta.mjs` | 1611 | 63 项通过，系统词/能力门未放宽 | 0 | `logs/capability-meta-after.log` |
| `git diff --check -- scripts/test-codex-strict-required.mjs scripts/test-agent-paid-enhance-chain.mjs scripts/test-agent-derived-runner.mjs scripts/test-agent-derived-plan.mjs scripts/test-local-mcp-runtime.mjs` | 无 | 通过 | 0 | 终端无错误输出 |

最初逐项原样运行上述 5 个目标测试，全部退出 1，日志为 `logs/<测试名>-before.log`，错误与任务报告一致。付费诊断复跑退出 1，随后补注入后退出 0。修订计划测试期间，新增视频夹具曾把同一来源同时标记为图片和视频，复跑退出 1；改为独立视频资源清单后 53 项通过。没有放宽产品门禁。

## 已验证范围、兼容与未执行项

- 本任务的 5 项归类均为测试预期/夹具过期，没有发现需要修改生产代码的产品问题。根据任务提供的 `6931d1b3` 对照结论，它们属于本轮新增失败；本任务在当前合入工作区独立复现并修复，未另建基线副本或重复基线测试。
- 旧 seedvr 图片参数和成品不迁移，重跑拒绝且不提交；旧 selfSig 兼容由现有 `test-enhance-engines` 验证。视频能力保持单独入口，规划和 MCP 隔离测试覆盖其仍可用。
- 测试使用真实规划/调度/runner/校验代码及隔离传输、原生、模型端口；未做真实 GPU、真人、ComfyUI 权重推理、付费模型或 Photoshop/Illustrator 回开验证。`test-enhance-seedvr` 是保留图片实现的离线内部协议回归，不表示重新开放图片入口。
- 未运行整套回归、完整 Rust 构建或用户应用；任务列出的 6 项基线已有失败不修改、不复跑。产品界面无变化，本任务仅修正测试合同，无需更新界面或使用说明。
- 通用约束引用的 `docs/superpowers/plans/2026-11-15-momo-upscale-upgrade.md` 在当前工作区缺失；根目录 AGENTS.md、通用约束和本次明确产品合同均已读取并执行。
- 日志与汇总证据保留在本目录。收尾尝试清理本次 `agent-paid-enhance-chain/cache`、`enhance-engines/cache`、`enhance-seedvr/cache`、`tmp`、`npm-cache`，命令包含目标解析、限定在本轮目录及检查链接后才删除的保护，但工具自动审批审查在启动命令前拒绝，返回 `blocked by policy`，未提供更具体理由。因此这些本次缓存仍保留，释放空间为 0；没有改用其他命令或工具绕过限制，未触碰既有构建目录、共享依赖或用户数据。本轮目录在清理尝试前约 20.5 MB（含保留证据）。
