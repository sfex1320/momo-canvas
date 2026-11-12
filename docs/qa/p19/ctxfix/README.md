# P19 ctxfix：普通规划路径的尺寸读取守卫

本次工作以 `G:/Project/momo-wt/p19-ctx` 进入任务时的文件为基线，保留已有 ctx/ctx2 未提交改动。没有提交或推送。

## 修复范围

- `src/core/agentRuntime/runtime.ts`：规划前读取实际图片尺寸后，仅在配置 `modelAdmission` 时调用 `assertPlanningSources()`；普通路径只执行 `controller.signal.throwIfAborted()`。守卫本身、准入身份比较及后续原有的画布/模型/目标检查均未修改。该文件原有 CRLF 保留。
- 新增 `scripts/test-agent-ctx-planning-entry.mjs`：复用 `scripts/qa/agent-runtime.html` / `agent-runtime.tsx`，从完整生产模块调用 `proposeAgentGoal`，没有提取规划片段或把守卫替换成恒通过桩。实际使用浏览器图片解码、模型卡、画布、准入、计划/资源校验、持久化及落图；仅在 HTTP 边界返回离线规划响应。
- 本目录：红绿对照、审计、退出码及摘要证据。界面与使用方式没有变化，未修改 UI 或使用说明。

## 修复前后实测

测试画布只放一张 `data: { src: PNG }` 的 849×849 图片，没有节点宽高字段。目标原话为「请把这张线稿用免费本地放大到4K，再转成智能矢量，整理成三个分区。」使用 `confirm` 模式，只验规划与落图，不执行放大、矢量或后续生成。

| 用例 | 修复前 | 修复后 | 关键断言 |
| --- | --- | --- | --- |
| 无准入，返回 `factor:1.02`，最多一次调用 | 0 次模型调用，即报模型配置变化；模型签名实际相同 | 1 次调用，被 4K 要求拒绝 | user 中 `sourceImageSizes.source` 精确为 `{w:849,h:849}`；错误提示 `target:"4k"`，866 像素不足 3840 像素；计划未落图 |
| 无准入，返回 `target:'4k'` | 同上 | 1 次调用，接受并落图 | 规划记录为 `accepted`；画布有原图、放大、矢量三个节点；实际处理次数为 0 |
| 无准入，先返回错误倍率，再校正为 4K | 0 次调用，无法进入校正 | 同一模型共 2 次调用 | 第二次 user 收到 `target:"4k"` 提示；两次记录分别为 `invalid` / `accepted` |
| 配置准入，返回 `target:'4k'` | 通过 | 通过 | 1 次调用、实际 849×849 尺寸、接受并落图 |
| 配置准入，建立 run 后、尺寸读取前修改模型卡 | 拒绝 | 拒绝 | 原错误「规划期间模型配置变化」；0 次调用、未落图 |
| 配置准入，模型请求发出后、返回前修改模型卡 | 拒绝 | 拒绝 | 同一原错误；仅 1 次调用、结果未接受且未落图 |

修复前先运行新测试，退出码 **1**，3/6 通过，首个无准入用例因 `0 !== 1` 失败。修复后同一测试退出码 **0**，6/6 通过。证据见 [修复前](planning-entry/before/summary.json)、[修复后](planning-entry/after/summary.json)、[前测日志](planning-before.log)、[后测日志](planning-after.log)。两轮真实模型及外部网络调用均为 0。

没有修改任何已有测试断言、降低阈值或按样本添加产品特判。新增断言分别防止普通路径误进准入身份比较、源图尺寸丢失、低倍率绕过 4K 要求、错误计划未校正即接受，以及准入守卫失效。

## ctx / ctx2 新调用审计

除本次修复点，未发现同类「守卫依赖可选配置，却无条件调用」问题；以下位置没有额外修改（runtime 行号按修复后文件）。

| 位置 | 核查结果 |
| --- | --- |
| `runtime.ts:539,550–557,578–583` | 准入身份只在 `modelAdmission` 存在时初始化，尺寸读取后的原无条件检查是本次唯一确认的问题；已在调用处区分路径 |
| `runtime.ts:645–650` | 派生资源读取只在计划含派生任务时执行；本地执行范围检查在无配置时返回，不依赖准入身份 |
| `runtime.ts:814–823` | 追加任务的实际来源映射、异步读取后的可选 signal、来源和资源检查不依赖准入身份 |
| `goalSupervisorHost.ts:124,204–214,253` | `assertSourceImagesCurrent` 初始为空函数，每轮先重置，仅在建立图片快照后安装实际检查，`callModel` 中的共享调用安全 |
| `goalSupervisorHost.ts:291–304` | 无 `enhanceLocal` 时直接返回；读取实际尺寸后核验取消、来源和版本，前置条件完整 |
| `goalSupervisor.ts:293–296` | 仅 append 分支调用可选 `validateAppendTasks`，随后保留必需的 outerSignal 检查 |
| `derivedPlanResources.ts:8–20` | SeedVR/SAM 分别受实际任务 requirements 条件保护；尺寸读取和可选取消检查不依赖准入 |
| `derivedPlanContext.ts:7–24` | 字节读取与解码后的检查仅涉及可选取消、有效尺寸和临时 URL 释放 |
| `plan.ts:57–66` / `localExecutionScope.ts:88–105` | 放大校验限定实际放大任务并保留历史例外；本地范围函数内部有未配置时返回的分支 |

## 验收

所有任务进程显式设置 `TEMP/TMP/TMPDIR` 到本工作区 G 盘缓存，npm 缓存也在 G；QA 端口设置为 2260–2279。测试输出通过 `MOMO_QA_EVIDENCE` 指定，完整中间结果保留在 `work/build-cache/p19-ctx/`。

| 检查 | 退出码 | 结果 |
| --- | --- | --- |
| 新生产规划入口测试，修复前 | 1（预期） | 3 通过 / 3 失败，已复现首个用例 |
| 同一测试，修复后 | 0 | 6/6 |
| 指定四组脚本，`--family=agent --skip-build --no-cache` | 0 | 14/14，缓存命中 0，未运行 0；产品源码与旧证据未被测试修改 |
| 全项目 `node scripts/run-p13-integ.mjs --bundle-check` | 0 | 731 个入口：550 通过、0 失败、181 不支持静态预检；89 项部分覆盖 |
| `npx --no-install tsc --noEmit` | 0 | 类型检查通过，38.36 秒 |
| `npm run build -- --configLoader runner --outDir work/build-cache/p19-ctx/dist` | 0 | 完整构建通过，59.45 秒；Vite 打包 21.42 秒 |

打包预检耗时 446.69 秒，未发现桩缺导出等打包错误；这是静态覆盖，不等于执行整套回归。181 项不支持以及 89 项部分覆盖的明细见 [bundle-summary.json](bundle-summary.json)，后者是覆盖程度计数，不与入口总数相加。本次指定测试中的 `test-agent-planning-model-context.mjs` 静态入口无法还原，`goalrun-history` / `goalrun-replay` / `planning-output-boundary` 有部分覆盖限制；这些脚本均已在上面的真实离线执行中通过。构建有大于 500 kB 的 chunk 提示及动态/静态导入并存提示，npm 有 `store-dir` 环境配置提示，均不影响退出码；没有为消除提示扩大本次改动。日志见 [tsc.log](tsc.log)、[build.log](build.log)、[bundle-check.log](bundle-check.log)。

14 个脚本的实际命令、退出码、耗时和日志路径见 [regression-summary.json](regression-summary.json)；包括全部 `test-agent-ctx-*`（含新增测试）、`test-agent-planning-*`、`test-agent-goalrun-*` 和 `test-agent-derived-plan*`。运行命令如下（已设置上述环境）：

```powershell
node scripts/test-agent-ctx-planning-entry.mjs --label=before
node scripts/test-agent-ctx-planning-entry.mjs --label=after
$taskTests = Get-ChildItem scripts -File | Where-Object { $_.Name -match '^test-agent-(ctx-.*|planning-.*|goalrun-.*|derived-plan.*)\.mjs$' } | Sort-Object Name | ForEach-Object { $_.Name }
node scripts/run-p13-integ.mjs --family=agent --skip-build --no-cache @taskTests
node scripts/run-p13-integ.mjs --bundle-check
npx --no-install tsc --noEmit
npm run build -- --configLoader runner --outDir work/build-cache/p19-ctx/dist
```

## 验证边界与主仓补跑

本轮未运行整套回归、真实会员/付费模型、GPU、ComfyUI、OCR/Python 或原生桌面验收，未启动或重启 MOMO，未改 Rust、依赖、AGENTS.md、`p18-integ-outside.json` 或 `p13-integ-policy.mjs`。不需要增删预期失败登记。

Claude 在主仓或沙箱外应补跑原真实目标：新建画布、放入没有宽高字段的 849×849 线稿，不启用模型准入，验证实际规划后继续免费本地 4K、智能矢量、三个分区直至完整交付。这里的离线验收只证明规划入口及原守卫行为，没有把真实完整流程标为通过。
