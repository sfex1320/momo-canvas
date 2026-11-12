# P19 intfix：合并后的 Agent 测试宿主修正

本轮修改九个目标测试脚本，另修正一个冷存储浏览器测试的隔离宿主和缓存路径。产品源码、Rust、依赖、历史只读夹具、AGENTS.md、预期失败登记和回归策略均未修改；没有提交、推送、启动 MOMO 或访问用户 AppData。界面无变化：本次修正的是离线测试宿主，生产界面和业务行为保持原样。

## 根因和改法

| 测试（均为 `scripts/test-agent-*.mjs`） | 原因及引入来源 | 修正 | 修前退出码 | 专项修后退出码 / 检查数 |
|---|---|---|---:|---:|
| local-execution-scope | P19 derived 将派生规则迁至登记表后，AST 抽取的 Runtime / bridge 片段遗漏 `isAgentDerivedKind`、`agentDerivedRequirements` 等词法导入 | 抽取宿主导入真实 `derivedTask`、`derivedCapabilities/index` 纯函数；可选 delta 入口补实际探活检查所需的无 IO 端口。汇总产物改走 `MOMO_QA_EVIDENCE` | 1 | 0 / 26 |
| goal-evidence-facts | P19 derived 新增的 plan schema 查询依赖 `getAgentDerivedCapability`，抽取宿主未保留导入 | 仅补真实登记表 helper 导入 | 1 | 0 / 12 |
| goal-decision-abandon | P19 ledger 在 `goalSupervisorHost` 顶层登记停止回调，旧桩把登记本身当作执行 | 增加只校验回调类型的登记端口，不调用回调、不结算或写账 | 1 | 0 / 22 |
| arrange-precondition | 同上 | 同上；其余未覆盖执行边界继续抛错 | 1 | 0 / 33 |
| semantic-work-sections | P19 ledger 在 BoardStore 顶层增加 `configureAgentLedgerBoards`，旧隔离桩把纯登记当作 IO | 补无副作用登记端口；真实 BoardStore 事务、快照和撤销实现保留 | 1 | 0 / 34 |
| semantic-canvas-sections | 同上；历史资产路径另指向用户 AppData | 补登记端口；按工作区历史 manifest 中同 assetId 的现成副本读取图片，追加目录、长度、SHA 检查 | 1 | 0 / 113 |
| feed-known-preflight | P19 ledger 新增 `useAgentRunArchives` 状态订阅，真实 Zustand 调用 React 默认导出上的 `useCallback`，旧 React 桩缺该接口 | 补 `useCallback: f => f`，保留真实状态订阅和继续入口守卫 | 1 | 0 / 42 |
| image-edit-rework | P19 goal 返工修正让 `reworkAgentTask` 动态读取 `./textRepairSources`；抽取块的 resolveDir 在项目根，运行时错误地相对 scripts 解析 | 只将该抽取块的 imports 和 resolveDir 对齐真实 `src/core/agentRuntime` 目录，执行真实来源校验模块 | 1 | 0 / 21 |
| comfy-policy-confirm | P19 ledger 的 `loadAgentRuns → readAgentLedgerBoards` 调用已登记的完整 BoardStore 初始化，越过本专项原本仅隔离 JSON 的边界；首个异常来自画布备份 `loadJSON`，并非需要开放账户访问 | 保留真实 Store / boardLedger / 冷存储实现，测试入口显式将画布清单来源设为未装配，沿产品已支持的独立 Store 路径执行。原禁止账户/模型的端口继续抛错 | 1 | 0 / 9 |

九项原有业务断言均未修改、删除或放宽；没有降低阈值，没有按样本修改产品行为。semantic-canvas 仅新增四条来源核验断言。附加的 `local-execution-scope --delta-v2 --label=intfix` 为 7/7、退出 0。

图片副本来自 `work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/已验证成果-未完成自主交付/复用图片.png`，assetId 为 `h_vDcWV1eY`，3865 字节，SHA-256 为 `015c31b00c6bbb73463c9521b42458b55917df05c16e74b588927ab5e6b4d45f`。未探测或读取原 AppData 路径，未修改历史 manifest 或原资产元数据。

根端另用 esbuild metafile 检查真实 `derivedCapabilities/index` 和 `derivedTask` 的 13 个运行时依赖，没有 Store、services、persist、runner 或 capability/builtin 依赖；本轮无需修产品代码。修改脚本的 CRLF 均保留。根端还将各修改脚本的原始 assert 调用与 HEAD 逐一比对，当前 650 条原始调用全部保留，另新增 4 条来源核验和 2 条详情折叠/展开核验；详见 [assertion-audit.json](assertion-audit.json)。

## 验证方式与结果

所有命令在本工作区执行。TEMP/TMP/TMPDIR、npm 缓存、Vite 缓存和测试产物均指向 G 盘本工作区 `work/build-cache/p19-intfix`；QA PORT/PORT_START 为 2160、PORT_END 为 2179。Agent 全家族使用 full、12/6 并发、no-cache，不跑全项目行为回归；单项浏览器测试使用独立来源和端口。

| 命令 | 退出码 | 结果 |
|---|---:|---|
| 九项专项，逐项运行 | 逐项 0 | 312 条检查通过；同九项在全家族中全部再次通过 |
| `--family=agent --skip-build --no-cache --full` | 1 | 274 项：250 通过、24 失败、0 缓存、0 未执行；578408ms；原产品源码与既有证据未变化 |
| `npx tsc --noEmit` | 0 | 66275ms |
| `npm run build -- --configLoader runner --outDir work/build-cache/p19-intfix/dist` | 0 | 99939ms；保留原有大分块提示 |

全家族与可恢复的 70 项失败名称逐一比较：新增失败为 0，46 项旧失败本轮通过。余 24 项中 22 项缺夹具，另两项为 `test-agent-dev-checkpoint.mjs` 的原项目标记核验、`test-agent-video-duration-update.mjs` 的既有 URL helper 类型错误。完整名单与原始非零码见 [agent-family.json](agent-family.json)，未把缺夹具当成通过。保留旧失败的原日志；当前统一登记中没有需要新增或删除的 Agent 预期失败条目。

三个 Agent 浏览器测试 g2 / p19-design / p19-layout 已在本轮家族中通过。全入口 `--bundle-check --skip-build --no-cache --full` 退出 0：687 入口，507 passed / 0 failed / 180 unsupported / 82 partial，785912ms。unsupported 和 partial 均未记为完整行为覆盖，详见 [bundle-check.json](bundle-check.json)。冷存储 UI 最终独占复验退出 0：10/10，真实浏览器无 pageerror，原 15 秒门限保留。四个浏览器专项均通过，三主题和窄窗截图见 [screenshots](screenshots/)。

## 基线比对范围

`docs/qa/p19/derivedint/agent-family.md` 与 `docs/qa/p19/goal/baseline-comparison/notes.md` 能恢复相同的 70 项最终失败名称：67 项缺历史夹具，另有脱敏目录快照、URL helper、工作区/EOL 环境各一项。Goal 和 ledger README 引用的部分机器 JSON 未带入此快照，ledger 的旧 74 项名称集合不能恢复，未凭数量补造基线。

此次新增的历史夹具使部分旧失败能够继续执行，逐项以本轮实际日志判断。缺夹具、超时或环境错误均保留实际非零退出码，不记为通过。未修改 `scripts/qa/p18-integ-outside.json` 或 `scripts/qa/p13-integ-policy.mjs`，需要集中清理的旧预期失败登记将在最终汇总列出。

## 交付与未执行范围

最终交付包括本 README、紧凑汇总 JSON、关键前后日志和浏览器截图。没有执行 Rust、真实 GPU/ComfyUI/OCR/Python、真实网络或付费模型、原生桌面操作；这些仍由主仓按原有分工验收。

证据提取后尝试清理本轮目录，被自动审批审查在启动进程前拒绝，原因 `blocked by policy`。保留 `work/build-cache/p19-intfix` 共 660163866 字节（约 629.6 MiB），释放 0 字节；没有改用其他工具、命令或权限模式重试。原 node_modules 条目数仍为 27，夹具未清理。详见 [cleanup.json](cleanup.json)。

## 冷存储浏览器宿主补充

`test-board-agent-cold-storage-ui.mjs` 抽取的真实 RunMessage 在 P19 ui 合并后新增 `agentUserStatus` 纯展示函数与 `AgentRunPlan` 组件，旧浏览器夹具没有导入，实跑产生 `agentRunUserStatus is not defined` 并等待卡片超时。补真实模块导入，不替换展示结果、不改业务断言；缓存目录改为优先读取 `MOMO_QA_CACHE`，避免该脚本把本轮临时文件写到旧 p19-ledger 目录。15 秒门限保留。原直接运行在 2179 的监听 EACCES 和首次驱动失败日志均保留；首次补导入复验与全入口预检重叠，在导航阶段超时，该次继续记为失败，后续按独占条件复验。

冷存储独占复验还确认了 P19 ui 的另一项有意改动：原始任务摘要已收进默认折叠的「详细记录」。测试先断言详情关闭，再真实点击展开并断言打开，然后执行原有 `innerText()` 原文匹配；该匹配表达式保持逐字不变。该调整核验同一份原内容在实际入口内仍可读取，未弱化保全要求。修改后 10/10 退出 0，12015ms（驱动总耗时19562ms）。此前 EACCES、缺 helper、并发导航超时和折叠内容失败均保留原日志，没有覆盖成通过。

全仓预检后只为上述浏览器交互增加了五行，故对该 leaf 又做一次静态预检：退出0、unsupported=1（动态虚拟入口无法静态恢复），不冒充链接通过；最终真实浏览器运行已覆盖该入口。其余 9 个目标脚本和产品源码在全家族/全仓预检后均未再修改，因此不重复全家族、TSC或构建。

## 修改文件

- `scripts/test-agent-arrange-precondition.mjs`
- `scripts/test-agent-comfy-policy-confirm.mjs`
- `scripts/test-agent-feed-known-preflight.mjs`
- `scripts/test-agent-goal-decision-abandon.mjs`
- `scripts/test-agent-goal-evidence-facts.mjs`
- `scripts/test-agent-image-edit-rework.mjs`
- `scripts/test-agent-local-execution-scope.mjs`
- `scripts/test-agent-semantic-canvas-sections.mjs`
- `scripts/test-agent-semantic-work-sections.mjs`
- `scripts/test-board-agent-cold-storage-ui.mjs`
- `docs/qa/p19/intfix/`：原因、汇总、前后日志、基线失败日志与四个浏览器专项截图。

## 主仓后续验收

本轮已达成九项目标与四个浏览器专项修复，家族无新增失败。主仓仍需按统一门禁跑完整回归；补齐 [agent-family.json](agent-family.json) 列出的22项历史夹具，并分别处理 dev-checkpoint 项目标记与 video-duration-update 的既有 URL helper 问题。本轮不把这些保留失败扩展为已通过，不请求新增付费/硬件执行。
