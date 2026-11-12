# P19 sections：相邻引号分区名

基线：`c99f0edf897a7cb8f5cc64c8545480cc06cc585b`（snap11）。界面无变化：本轮修复已有分区入口的原文解析，继续使用现有三区、排版状态和错误提示；不新增控件或修改布局。

`namesIn` 在完整引号名称之后再次遇到名称起始引号时切分；名称间可无空格、有空格或混用顿号。中文双引号、两种直角引号、书名号、半角双/单引号共用原有配对表。引号内的顿号、斜杠和「和」仍属于名称，整段一对引号包住列表的旧语义也保留。数量不符、规范化重名、保留/然后/或等指令词、未闭合引号、空名称、方位冲突及冻结来源校验均未放宽。

改动文件：

- `src/core/agentRuntime/semanticSectionRequirements.ts`：仅修改名称切分。
- `scripts/test-agent-sections-quoted-list.mjs`：139 项解析和冻结清单回放断言；不监听端口。
- `scripts/fixtures/p19-sections-replay.json`：run7 的约 13KB 脱敏投影，保留全部 24 条冻结要求，匿名画布/节点标识，去除账户、模型、会话、媒体、文件路径和执行历史。
- `scripts/test-agent-derived-sections.mjs`：在既有离线排版宿主中回放 run7 冻结清单，验证真实工具 apply、成果归属、来源回执及再次排版不套组。
- `scripts/test-agent-planning-timeout-browser.mjs`：只更改端口断言，接受 `MOMO_QA_PORT` 指定的 1–65535 整数，其他行为不变。
- 本目录：验收汇总、日志和已有布局组件的三主题/窄窗口回归截图。

回放结果：

| 检查 | 修复前 | 修复后 |
| --- | --- | --- |
| 新增引号列表测试 | 43 通过、96 失败，退出 1 | 139 通过、0 失败，退出 0 |
| 派生分区测试（含新增 run7 用例） | 140 通过、1 失败，退出 1 | 141 通过、0 失败，退出 0 |
| 规划超时测试使用端口 2560/2568 | 2560 被旧 worker 端口断言拒绝，退出 1 | 2568 完整 9 场景通过，退出 0 |
| run7 原文件全部冻结要求 | 历史 apply 返回分区歧义 | 原文件只读重算得到「原图、放大、矢量」，`unmet=[]`；四条候选签名相同 |
| 模拟画布 apply | 同一冻结清单阻断，未提交 | 原图输入→原图，enhanceLocal→放大，vectorize→矢量；恰好 3 个顶层组，再次 apply 的组与节点完全一致 |

`run7-direct-replay.json` 记录直接读取原文件的结果及 SHA-256：`4ef7c5901d77ac3301817b33b3f3e9894c5befca321259714299536eb614ab36`，回放前后相同。入库夹具没有复制 run7 的真实输出或执行证明。模拟画布沿用既有 `derived-sections` 的 run3 离线合同投影（旧记录缺少 `derived-upscale`，仅测试副本按已有 849→3840 尺寸生成当前检查；截断矢量正文在副本重算输出指纹），本轮没有重跑放大、矢量或验收 run7 的 4096×4096 原文件。

各项最终退出码：

| 命令 | 退出码 / 结果 |
| --- | --- |
| `node scripts/test-agent-sections-quoted-list.mjs` | 0；139/139 |
| `node scripts/test-agent-derived-sections.mjs` | 0；141/141 |
| `node scripts/test-agent-canvas-layout.mjs` | 0 |
| `node scripts/test-agent-p19-layout.mjs` | 0；31/31 |
| `node scripts/test-agent-p19-layout-ui.mjs` | 0；三主题、窄窗口、无浏览器错误/外部请求 |
| `node scripts/test-agent-arrange-precondition.mjs` | 0；33/33，网络调用 0 |
| `node scripts/test-semantic-cutout-plan.mjs` | 0 |
| `node scripts/test-semantic-cutout-repair.mjs` | 0 |
| `node scripts/test-semantic-cutout-flow.mjs` | 0；本地模型/SAM 边界隔离，无真实 OCR/Python |
| `node scripts/test-agent-planning-timeout-browser.mjs` | 0；9/9，无浏览器错误/外部请求 |
| `npx tsc --noEmit` | 0 |
| `npm run build -- --configLoader runner --outDir work/build-cache/p19-sections/dist` | 0；保留原有大 chunk 提示，未改阈值 |
| `node scripts/run-p13-integ.mjs --bundle-check` | 0；passed=559、failed=0、unsupported=182、partial=90，488.356 秒 |

打包预检只检查测试入口能否链接，不执行业务断言；`unsupported`/`partial` 按驱动原样保留，不能视作相应业务测试已通过。本轮三个改动的测试入口均通过预检。`bundle-check.json` 逐项保留状态、检查数、错误和限制，重复的完整输入路径列表改为数量与列表哈希。

已有布局组件回归截图：[云白](screenshots/light-before-after.png)、[深空蓝](screenshots/dark-before-after.png)、[深邃黑](screenshots/black-before-after.png)、[窄窗口](screenshots/light-narrow-before-after.png)。这是既有布局界面的回归证据，run7 的排版采用上文说明的离线宿主验证。

全部测试使用本工作区的 G 盘临时/证据目录及 2560–2579 端口段。`arrange-precondition` 第一次因旧历史路径缺失退出 1；随后从**本工作区** `work/build-cache/agent-native-fixtures/agent-runtime.json` 只读副本提取原 run6 到测试原路径，原字段未改，再跑 33/33。没有从工作区外读取项目或 AppData，来源及哈希见 `arrange-fixture-provenance.json`。

被修改的既有断言只有端口范围断言：原断言约束某个 worker 的端口段，会拒绝回归驱动的合法分配；新断言增加整数校验并保留 TCP 合法范围。产品行为、分区门槛和已有业务断言未降低；其他既有测试只增加用例。

本轮缓存清理未执行：自动审批拒绝了递归删除本轮缓存目录的命令，返回 `blocked by policy`，没有改用其他命令、工具或权限模式绕过。编译/测试缓存、原始 run7 及提取的 run6 夹具均保留；释放空间为 0。缓存现状和拒绝记录见 `cleanup.json`，需由主仓/沙箱外后续清理临时编译产物，保留原始记录和测试夹具。

未执行整套回归、真实网络/付费模型、真实 GPU/ComfyUI/OCR/Python 或原生 MOMO。未修改 Rust、依赖、全局设置、预期失败/排除登记；无登记增删建议；未提交或推送。主仓或沙箱外仍需用实际新建画布走一次会员总控的最后排版与 complete，并由合并方执行整套回归。
