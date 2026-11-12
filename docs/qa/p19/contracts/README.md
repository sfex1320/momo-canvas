# P19 contracts

基线 `948e1d760695afb31e28b8c68d3e4fb28f8af9f1`。本轮第 2–6 项已实施；**第 1 项安全本机恢复未完成**。没有修改 Rust、依赖、账户、AGENTS.md 或两份统一登记政策；没有提交、推送、启动 MOMO/真实 ComfyUI 或请求 APIMart。全部编译、缓存和测试临时文件位于本工作区 G 盘。

| 项目 | 结论、依据、改动和测试 |
| --- | --- |
| 1. ComfyUI 本机恢复 | **未完成，安全拒绝读取。** `git log -S` 定位主线 `3292f9e8` 首次纳入 HTTP-only 版本；更早独立检查点 `ae4938a5` 仍有本机回退。移除理由保存在源码注释：仅同名文件缺少原任务/字节来源证明，集中提交没有更细的安全说明。尝试的受限回退通过静态边界测试后，被真实 Windows junction 换入/换出竞态反例推翻（[证据](comfy-rejected-race.json)）。现有原生端口不提供同句柄最终路径核验，用户禁止修改 `src-tauri/`，故撤回候选，两个公开本机读取函数明确拒绝。原图片测试 exit 1；原视频测试仍 22/27、exit 1；新测试只证明拒绝与预先取消 22 项、exit 0，**不代表本机恢复完成**。 |
| 2. APIMart | 保留有依据的首尾帧角色转发；实际多参考图仍仅首图。`73a0055d` 有官方字段核对注释，`eca304a4` 已记首尾帧路线及服务未验边界。预检与真实参数弹层如实说明顺序、第二及后续不发；测试逐值核请求体与全部拒绝路径。原 1 通过/2 失败 → 5/5、exit 0；三主题及窄窗通过。[历史及逐条断言理由](apimart-history.md)。 |
| 3. 画布恢复 | 基线已经满足暂停未知/已提交 → blocked；`src/core/canvasTask/execution.ts:259` 无需改产品。测试增加已知失败/已阻止、历史 unknown 后接 done，以及真实 `cancelRun → pauseCanvasRun` 只请求停止、不改写记录的边界。基线 10 项 exit 0 → 13 项 exit 0。 |
| 4. 历史诊断 | 删除 P11 一次性主机诊断脚本；历史源码树不存在，不再是现役产品契约。旧文档/JSON 内的可执行引用改为 `retired/p11-host-diagnostic`，保留原结果。现役脚本/登记的剩余旧文件名仅位于禁止修改的统一登记文件，交由 Claude 删除；本交接列名用于说明待删登记。 |
| 5. 长任务清单 | 原清单漏记多轮新入口。逐项审计 191 条差异，新增项目明确归属/继承或排除理由；删除/迁移给出提交依据。额外发现“换成真字体”的 OCR 未经父任务，已接入现有 `action`，保留取消与失败传播。当前原测试 exit 0：1922 异步入口、264 标记、34 归属合同、8 类重开映射和 RUNNERS 全表；两项反向删除新键均 exit 1。[完整审计](coverage-audit.md)。 |
| 6. 聚合入口 | 仅三项原生快照行改为 `NOT_RUN`，显示“未执行（需原生环境）”，不计失败；其余行保持原判定。原生三项定向 exit 1 → exit 0。完整 79 项最终为 72 PASS / 4 FAIL / 3 NOT_RUN、exit 1；FAIL 是两项已知 Agent 契约和两项本工作区缺历史夹具。详情见 [汇总](summary.json)。 |

## 验证范围

最终命令、退出码、家族逐项状态见 [summary.json](summary.json)，完整聚合逐行结果见 [aggregate-results.json](aggregate-results.json)。构建/类型检查分别为 `npm run build -- --configLoader runner --outDir work/build-cache/p19-contracts/dist`、`npx tsc --noEmit`，均 exit 0。全仓 `--bundle-check` 的真实完成结果以 [bundle-check.json](bundle-check.json) 为准；静态不支持预检的项不冒充已执行。

本次全仓静态检查实测 2,034,348ms，exit 0：481 项通过、0 项打包失败、182 项不支持静态预检；79 项只有部分覆盖。它没有执行这些测试的完整业务断言。

| 家族 | 基线 | 最终 | 结论 |
| --- | --- | --- | --- |
| `--family=core` | 15 通过，exit 0 | 15 通过，exit 0 | 无新增失败 |
| `--family=board` | 6 通过，exit 0 | 6 通过，exit 0 | 无新增失败 |
| `--family=director` | 14 通过/1 失败，exit 1 | 14 通过/同 1 失败，exit 1 | `test-director-audio-title-render` 缺 `src-tauri/target/debug/deps`；本轮不编译 Rust，无新增失败 |

相关 ComfyUI 执行、任务生命周期、上传、输入映射、节点显示，以及 OCR 任务登记单测均 exit 0。原图片/视频恢复测试保持非零，不调整原断言。

三主题截图：[云白](screenshots/light.png)、[深空蓝](screenshots/dark.png)、[深邃黑](screenshots/black.png)、[420px 窄窗](screenshots/narrow.png)。截图使用真实参数组件、隔离内存配置和独立浏览器来源，未加载用户数据；检查说明与请求体一致、无横向越界、无页面错误及外部请求。浏览器已结束；没有桌面接管。

## 未通过和未执行

- 安全本机恢复需要后续允许修改原生代码：只读打开文件后，在**同一文件句柄**上核对最终路径、原配置根和 output/temp 边界，再读取字节；拒绝符号链接/链接点及网络盘，并提供可取消、有时限的端口。仅 `canonicalize → 按路径重新打开` 或读前/读后检查仍不够。端口应返回已校验字节或受控副本，视频也不能再把未经保护的原路径交给后续重新打开。后续必须复跑真实链接竞态以及图片/视频正向、取消、超时、不存在和零 POST 测试，再接回摘要“从本机文件恢复”。本轮未交付这部分能力。
- Agent 契约：`test-agent-conversation-ui`（7/8）和 `test-agent-nested-group-inputs`（3/4），由其他任务处理。
- 两个额外聚合失败是历史夹具缺失；基线方式实际重跑也 exit 1：`test-agent-feed-known-preflight` 缺 `work/agent-runs/20261027-autonomy-native-acceptance/run-boot8-before-continuation.json`；`test-agent-input-group-policy-continuity` 缺 `work/agent-runs/20261019-assistant-convergence/parameter-group-chat-live-actual/returned.json`。提供的只读副本目录只有 `agent-runtime.json`、`comfy-templates.json`，没有代造或越界读主仓。
- 原生三项未执行：`test-agent-design-delivery-lifecycle`、`test-agent-goal-decision-abandon`、`test-agent-run-feed-delivery-view`。仍需 Claude 在主仓/原生环境补跑。
- 四项浏览器子项首次运行缺 `MOMO_QA_NODE_MODULES`，不是产品断言失败；补齐与回归驱动一致的运行时目录后，仅重跑这四项并合并结果。原始记录、重跑日志一并保留，未重跑整套。

## 待 Claude 统一维护的登记

本工作区没有改 `scripts/qa/p18-integ-outside.json` 或 `scripts/qa/p13-integ-policy.mjs`。

- 删除已退役诊断的登记（仍引用旧文件名 `test-p11-w6-host-diagnostic.mjs`）。
- 删除已通过的 APIMart 预检预期失败、长任务清单 historicalFailures。
- 图片/视频本机恢复仍未通过，保留对应失败登记及未完成说明。
- 聚合签名原来要求 `blocked:3`；现为 `notRun:3`。合并其他 Agent 任务和补齐历史夹具后，再按最终真实失败数更新，不把本轮额外 FAIL 直接改成未执行。

## 断言与清理

现有断言的有意变化仅为 APIMart 尾帧已发送的历史契约，以及原生未执行项的聚合退出规则；没有调低质量门槛。画布恢复增加边界，长任务原测试完全未改。被拒的 ComfyUI 候选、早期绿色日志均不计最终通过；[竞态复现脚本](comfy-rejected-race.mjs)对应撤回候选，非当前交付实现。

改动清单见 [changed-files.json](changed-files.json)。递归清理本轮目录的命令被自动执行策略拒绝，返回 `blocked by policy`，未给更具体原因；命令未执行，也未换命令/工具绕过。`work/build-cache/p19-contracts` 仍保留 3756 个文件、226,977,630 字节（约 216.5MiB），需沙箱外按授权范围清理。详情见 [cleanup.json](cleanup.json)；依赖条目数仍为 27，只读夹具完整。其他共享依赖和缓存未清理。
