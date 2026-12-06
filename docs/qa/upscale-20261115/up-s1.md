# up-s1 交付与验收

工作区：`G:/Project/momo-wt/up-s1`。未提交、未推送、未切分支。仅使用当前 Codex 与内置子代理；没有调用外部编码服务、独立 Codex CLI、付费媒体服务或真实 GPU。

## 结果

放大节点新增 `vosr`，位置在 local 后；图片「高清 → VOSR」入口改为创建预选 VOSR 的放大节点，不自动执行。批量、助手派生能力、MCP、标题与结果角标、报告及使用说明同步。

VOSR 协议层不读取 store，复用内置模板及 `runComfyTemplate` 的环回地址、倍率、尺寸和固定种子校验。自动选择最小可达 2–4 整数倍率，超 4× 只执行一次 4× 再重采样。Alpha 从原图缩放合回，透明区 RGB 清零；模型 RGBA 缩放采用 Alpha 加权避免暗边。不透明源保持不透明。

失败保留旧成品与原报告，不重试、不切换方式。取消只使用现有 `cancelComfyJob` 定向取消 prompt；旧服务不支持定向中断时停止采用结果，不触碰全局队列。每个异步边界核对原图/节点/画布与 signal；失效后只清理本任务原节点的运行态，不写回其他画布或重建节点。方式纳入缓存签名，切方式后下游不会沿用旧方式成品。

## 文件改动

| 文件 | 改动目的 |
| --- | --- |
| `src/core/types.ts` | 唯一方式清单新增 VOSR 标签、说明与桌面限制。 |
| `src/core/comfyVosr2.ts` | 新增共用倍率选择纯函数；旧模板内容、ID、校验规则不变。 |
| `src/core/enhanceVosr.ts`（新增） | 可用性检查、模板提交、定向取消、归属守卫、尺寸/Alpha 对齐与实际结果记录。 |
| `src/core/enhanceSeedvrPixels.ts` | 缩放增加显式可选 Alpha 加权；默认保持原 SeedVR2 算法。 |
| `src/core/services/comfy.ts` | `fetchObjectInfo` 增加可选刷新缓存参数，供修复环境后手动重新检查。 |
| `src/core/runner.ts` | VOSR 执行/报告/入库；保留旧结果、安全停止与清理；方式进入缓存签名。 |
| `src/modules/canvas/NodeEditMenu.tsx` | VOSR 快捷入口创建统一放大节点，按原图 4× 换算目标。去噪卡片未改。 |
| `src/modules/canvas/EditPanels.tsx` | VOSR 仅显示目标/格式，具体未就绪原因、倍率和格式提示、重新检查。 |
| `src/modules/canvas/nodes/EnhanceLocalNode.tsx` | 方式标题与 VOSR 实际结果角标。 |
| `src/core/enhanceBatch.ts` | 明确 VOSR 共享原 heavy 资源池，并发 1；沿原调度逻辑。 |
| `src/core/enhanceEstimate.ts` | VOSR 独立保守估算，复用模板与倍率函数，忽略隐藏本地参数/位深。 |
| `src/core/agentRuntime/derivedCapabilities/enhanceLocal.ts` | 共用清单、规划说明、可用性和实际 VOSR 路线核对。 |
| `src/core/agentRuntime/derivedCapabilities/legacy.ts` | 助手可选方式由唯一清单派生，继续排除实验 hybrid。 |
| `src/core/agentRuntime/derivedCapabilities/types.ts` | vosr 环境资源类型。 |
| `src/core/agentRuntime/derivedAvailability.ts` | VOSR 插件/权重及本机队列/GPU 只读预检。 |
| `src/core/agentRuntime/derivedPlanResources.ts` | 仅为实际引用 VOSR 的任务读取环境。 |
| `src/core/agentRuntime/bridge.ts` | 提交前再次检查 VOSR 环境。 |
| `src/core/agentRuntime/plan.ts` | 规划资源类型贯通。 |
| `src/core/agentRuntime/enhanceRequirement.ts` | 原话指定 VOSR 不误判 local，按子句/来源约束，防双图方式串扰。 |
| `src/core/agentRuntime/enhanceRequirementEvidence.ts` | 交付及纠正提示保留原话指定方式。 |
| `src/core/agentRuntime/capabilityCoverage.ts` | 移除旧 VOSR 尚未接入例外。 |
| `src/core/localMcp/processing.ts` | 免费方式校验由唯一清单派生，允许 vosr。 |
| `src/core/localMcp/tasks.ts` | 正确审阅标签，运行前核对 VOSR 环境。 |
| `src/core/localMcp/tools.ts` | 工具说明同步方式与前置条件。 |
| `src/core/localMcp/runtime.ts` | MCP 连接说明同步实际免费方式，不引入执行依赖。 |
| `scripts/run-task-coverage.json` | 登记 VOSR 异步入口与任务/取消归属，保持最小差异。 |
| `scripts/fixtures/agent-paid-descriptors.json` | 只更新 enhanceLocal 能力快照，其他能力逐项比对一致。 |
| `scripts/test-enhance-vosr.mjs`（新增） | 真实生产协议/像素代码，网络为替身；倍率、透明、原因、取消、守卫、不回退。 |
| `scripts/test-enhance-engines.mjs` | 真实节点/面板/runner 的 VOSR 集成、旧结果、换源/删除/切板、缓存、可再次运行、截图。 |
| `scripts/test-enhance-model.mjs` | VOSR 快捷入口只建统一节点；保留付费路径的原有测试。 |
| `scripts/test-enhance-batch.mjs` | VOSR 估算与跨批次 heavy 池串行。 |
| `scripts/test-enhance-batch-ui.mjs` | 共用下拉与浏览器桌面限制、VOSR 批次及取消。 |
| `scripts/test-local-mcp-processing.mjs` | vosr 创建、预检、地址变更拒绝及免费契约。 |
| `scripts/test-agent-derived-availability.mjs` | VOSR 插件/权重、队列/GPU、取消。 |
| `scripts/test-agent-derived-goalrun-enhance.mjs` | 规划、环境和实际方式证据。 |
| `scripts/test-agent-ctx-enhance-requirement.mjs` | VOSR 原话、否定、双图与视频作用域。 |
| `scripts/test-agent-planreq-coverage.mjs` | VOSR 指定方式贯穿交付要求。 |
| `scripts/test-agent-derived-registry.mjs` | 清单和能力快照同步。 |
| `docs/使用说明/MOMO超清增强-使用说明.md` | 入口、用途、倍率/目标、透明、未就绪处置与兼容说明。 |

这些新增辅助文件均由 VOSR 所需调用链、证据、缓存或回归门禁触发，没有改动其他业务。没有新增派生输出字段，沿用现有 resultEngine/reportDetail 等字段。

## 验证

开工先跑任务指定 11 个脚本和 tsc，全部退出 0，无基线已有失败。最终指定脚本、额外受影响测试、类型检查均退出 0。测试中的 ComfyUI、原生 IPC、付费绘画都是替身；不代表真实 GPU 或桌面原生推理通过。

| 实际命令 | 基线 | 最终结果/退出码 |
| --- | --- | --- |
| `npx tsc --noEmit` | 0 | 0；仅 npm 继承的 store-dir 配置警告。 |
| `node scripts/test-enhance-vosr.mjs` | 新增 | 9/9，0；[日志](alpha-green.log)、[汇总](vosr/evidence/vosr-summary.json)。 |
| `node scripts/test-enhance-visibility.mjs` | 0 | 10 项，0；[日志](final-test-enhance-visibility.log)。 |
| `node scripts/test-enhance-engines.mjs` | 0 | 22 项节点/面板＋导入的 model 25 项，0；[日志](final-engines.log)。 |
| `node scripts/test-enhance-seedvr.mjs` | 0 | 28/28，0；[日志](final-test-enhance-seedvr.log)。 |
| `node scripts/test-enhance-batch.mjs` | 0 | 0。 |
| `node scripts/test-enhance-batch-runtime.mjs` | 0 | 0。 |
| `node scripts/test-enhance-batch-ui.mjs` | 0 | 8 项，0，最终证据为 final-ui。 |
| `node scripts/test-local-mcp-processing.mjs` | 0 | 0；根端也独立重跑，[日志](final-test-local-mcp-processing.log)。 |
| `node scripts/test-capability-meta.mjs` | 0 | 63 项，0，系统词预算门通过。 |
| `node scripts/test-run-task-coverage.mjs` | 0 | 2158 异步入口/275 标记，0；根端也独立重跑，[日志](final-test-run-task-coverage.log)。 |
| `node scripts/test-agent-derived-goalrun-enhance.mjs` | 0 | 27/27，0。 |
| `node scripts/test-agent-ctx-enhance-requirement.mjs` | 0 | 32/32，0。 |
| `node scripts/test-agent-derived-availability.mjs` | — | 29 项，0。 |
| `node scripts/test-agent-derived-registry.mjs` | — | 0。 |
| `node scripts/test-agent-planreq-coverage.mjs` | — | 26/26，0。 |
| `node scripts/test-local-mcp-runtime.mjs` | — | 0。 |
| `node scripts/test-agent-paid-enhance.mjs` | — | 0。 |
| `node scripts/test-agent-paid-enhance-chain.mjs` | — | 0。 |
| `node scripts/test-agent-derived-video.mjs` | — | 0。 |
| `node scripts/test-agent-derived-local-chain-video.mjs` | — | 0。 |
| `node scripts/test-agent-derived-plan.mjs` | — | 0。 |
| `node scripts/test-agent-derived-evidence.mjs` | — | 0。 |
| `node scripts/test-agent-derived-runner.mjs` | — | 0。 |
| `node scripts/test-local-mcp.mjs` | — | 0。 |
| `git diff --check` | — | 0；仅 Git 换行格式提示。 |

批量/助手/MCP 每项完整日志及额外命令对应目录见 [子任务记录](agent-integration/REPORT.md)。根端最终退出码原件：[类型检查](final-tsc-result.json)、[节点/面板](final-engines-result.json)、[定向回归](final-targeted-results.json)。

过程中预期的红灯和基础设施失败均保留，不能当作基线失败或通过：

- 新模块测试先因缺功能退出 1；完善替身 system_stats、空权重选项后通过。新增透明暗边用例先复现中点 `[128,0,0,128]`（退出 1），修复后为 `[255,0,0,128]`（退出 0），见 alpha-red/alpha-green 日志。
- `node scripts/test-enhance-engines.mjs --case=VOSR`：先复现落入 local/清空旧结果，再补归属、终态和面板，最终由完整 22 项运行通过。中途固定同 ID 的宿主没有重开面板导致检查状态沿用，测试改用实际「重新检查」按钮，没有放宽产品规则。
- `node scripts/test-enhance-engines.mjs '--case=缓存|终态'`、`'--case=完成后切换方式|运行中改方式'`：退出 1。首次 runFlow 测试触发隔离持久层缺桩，改为公开真实缓存函数的测试宿主，未读用户任务记录。
- `node scripts/test-enhance-engines.mjs --case=完成后切换方式`：预期退出 1，证明切方式缓存未失效；修复后完整测试通过。
- 批量 UI 中途因新增 browser desktopOnly 限制退出 1，按真实禁用契约修正宿主后 final-ui 8 项完整通过。
- 内置只读审查复现了缓存、旧 running 残留和透明暗边三项问题；均补测试后修复，无未解决实质问题。

## 界面证据

人工查看了三主题 VOSR 面板与窄窗结果，控件、灰字、角标正常，无横向溢出。完整截图与边界 JSON 在 `final/test-enhance-engines/evidence/`：

- [浅色面板](final/test-enhance-engines/evidence/vosr-panel-light.png)
- [深色面板](final/test-enhance-engines/evidence/vosr-panel-dark.png)
- [黑色面板](final/test-enhance-engines/evidence/vosr-panel-black.png)
- [窄窗口结果](final/test-enhance-engines/evidence/vosr-result-narrow.png)
- [布局数值](final/test-enhance-engines/evidence/vosr-layouts.json)

使用 scripts/qa 既有 Vite 宿主，端口在 1560–1579；未进入桌面电脑控制，未启动或重启用户应用。

## 兼容与待补

- 缺省方式的旧节点仍按 local，旧成品保持可查看。引入方式签名后，旧缓存首次需要运行时会重新核算；不把旧方式成品用于新方式请求。
- 旧 VOSR 通用 ComfyUI 节点、模板 ID 和模板内容/校验保留，未强制迁移。
- SeedVR2 默认像素算法及原空白回退保持，28 项定向回归通过。付费模型、视频和一倍本地去噪契约未改。
- PNG 保留 Alpha；JPEG 不保留 Alpha；TIFF 沿现有 8 位 RGB 白底存储，不保留 Alpha，面板及报告明确说明。隐藏 bitDepth 不控制 VOSR。
- 真实 ComfyUI＋GPU、真实插件权重版本与原生桌面端到端验证未执行，按 brief 由主仓 Claude 负责；未跑整套回归或真实夹具重测试。
- 通用约束引用的 `docs/superpowers/plans/2026-11-15-momo-upscale-upgrade.md` 在此 worktree 缺失，已按本次详细任务书执行。
- 所有本次临时/缓存/截图/日志都在当前工作区的 G 盘任务目录。原定只删除本次 cache/tmp 编译临时目录的命令被自动审批审查拒绝，工具仅返回 `blocked by policy`；命令未启动，实际未清理、释放空间为 0。没有更换工具或命令绕过。缓存与日志、截图、交付证据全部保留；清理目标预检见 `cleanup-plan.json`，结果见 `cleanup-result.json`。
