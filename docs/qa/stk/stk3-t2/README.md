# stk3-t2：剩余回归失败核对

基线为 `4b919dfc9efc9170a095846e0672ba5461d02759`，仅在 `G:/Project/momo-wt/stk3-t2` 工作。QA 端口为 3360–3379，`TEMP/TMP/TMPDIR` 与测试缓存均在本工作区 `work/build-cache/stk3-t2`。使用内置 Codex 子智能体静态排查两个独立问题；没有调用外部编码服务，没有提交、推送、安装依赖或改 Rust，也没有读取 AppData、启动 MOMO 或请求真实模型。

## 标题逐项判断

| 失败项 | 判断与改动 | 前后证据 |
| --- | --- | --- |
| `test-stk-agent-titles-ui.mjs` | v 将当前计划、成果与画布统一为作品短名，是有意改动。精确期望改为 `图片 1 / 动图 2 / 矢量图 3`，继续核验计划与成果一致、真实提交参数、未提交时不冒认参数、任务数据不变、三主题及窄窗口；新增主卡片不出现完整执行长句的断言。 | 原日志实际正是这三个短名，见 `before/test-stk-agent-titles-ui.log`。 |
| `test-agent-p18-g2-ui.mjs` | 旧稿也走作品短名，丢掉了“人物小传原稿”等区分信息，属于误伤。产品展示投影只让已归档旧版使用原有的种类＋清洗后的短摘录，再追加完整版号；当前作品短名继续保留。该 UI 测试原断言不改。 | 本工作区修复前精确定位按钮计数为 0，期望为 1，见 `before/reproduced.json`；修后仍按原断言验“文本创作 · 人物小传原稿 · 第 1 版”及实际选中节点。 |
| `test-agent-p19-design-ui.mjs` | 当前任务定位名变化是有意改动。精确定位名由旧要求摘录改为 `图片 1`；同时精确核验全部三项计划和成果为 `图片 1 / 海报 2 / 图片 3`，实际选中仍须只有 `result-0`。尺寸指标、详细记录、交付要求和 3/8 计数继续验证。 | 本工作区修复前只有旧定位名等待超时，其余 9 项通过；见 `before/reproduced.json` 和原日志。 |
| `test-canvas-subscription-regressions.mjs` | 是上述两项的汇总入口。限定复跑原失败子项 `test-agent-p19-design-ui.mjs` 与 `test-stk-agent-titles-ui.mjs`，不扩展到整个画布回归。 | 汇总入口结果单独记录。 |

产品改动仅在 `src/modules/agent/agentRunPresentation.ts` 的旧版标题分支，不改变执行要求、任务状态、指纹、执行入口或当前成果标题。`taskDisplayTitle.ts`、`aiWire.ts` 未修改。同步更新 `docs/使用说明/MOMO自主创作-分区与版本.md`，说明当前作品短名与旧版辨识信息的查看位置。

## 被修改断言的理由

1. STK 的三个精确字符串跟随已确认的作品短名行为；没有改为模糊匹配或删除数量、顺序、一致性检查。透明背景、8 帧与 SVG 提交参数仍逐条对照实际回执，未把它们从验收中移除。
2. STK 新增对三条完整任务要求的反向检查，确保默认主卡片不展示执行长句；原任务快照不变检查继续保留。
3. P19 的原精确定位按钮改为精确新短名，并增加计划和成果两组完整精确数组检查；实际 Store 节点选择断言不变。另检查计划不含执行长句、详细记录保留完整“放大到 3840×3840”。
4. `test-agent-p18-g2.mjs` 原有全部断言保留，分别为完成替换与明确作废两条路径增加旧版完整短标题＋第 1 版的精确断言。没有放宽旧版内容、作废来源、定位或替换条件。
5. `test-image-continuity.mjs` 没有修改任何业务断言，只补充替身导出。

## 图片连续性替身

主仓日志的两个编译错误是 `imageNegativeSupport`、`imageSeedSupport` 未从 `../modelMeta` 替身导出。两函数只读取卡片协议与型号并返回支持状态；补入既有真实实现 re-export。HTTP、IPC、资产字节读取等执行边界及其拒绝/受控替身保持不变。没有用固定返回值掩盖模型能力判断。原错误见 `before/test-image-continuity.log`。

## 矢量面板

原日志并非只有 PASS：在“真实 DOM 行为测试”段存在 `FAIL 行为测试未能执行/中断`，`page.goto` 等待 `http://[::1]:3120/scripts/qa/vector-rebuild.html` 的 `domcontentloaded` 达 60000 ms 后失败。页面 DOM 行为断言当时还没执行，末尾“依赖状态”的 PASS 不能覆盖这次失败。

脚本接受 `MOMO_QA_PORT`；隔离 Vite 由主驱动共享服务启动，监听 `::1` 与页面地址匹配。`MOMO_QA_SERVER_READY` 只能证明监听成功。没有静态证据证明地址配置错误，故不猜测性修改产品、测试断言或超时。当前串行复跑结论与耗时以 `summary.json` 为准。

## 验收范围与限制

所有驱动均使用 `--normal`，外层并发与浏览器并发均设为 1；同一时间只跑一个驱动/构建，不跑整套回归。先做估算；本次显式选择 30 项，驱动自动追加 7 项链路冒烟，共 37 项。`--bundle-check` 按任务许可省略，实际逐项执行已包含相应打包路径。类型检查与生产构建另行记录。

搜索 `taskDisplayTitle|agentRunPresentation|agentCanvasTaskTitle` 在 `scripts/test-*.mjs` 命中 25 项，`scripts/qa` 无命中，完整清单见 `title-test-discovery.json`。其中 `test-agent-text-deliverables.mjs` 属于并行 stk3-v2，按本次禁止触碰约束未运行；其余 24 项全部纳入本次选择。另 5 个被 stk3-v2 占用的测试不命中搜索，也未运行或修改。受保护的 `textDeliverables.ts` 与六个测试均未修改。

缺历史夹具导致的失败保留真实退出码，不伪造夹具、不改策略登记、不降低断言。需要主仓补跑的精确路径与结果将在汇总中列出。

## 结果与产物

各项退出码、耗时、失败原因、截图与构建结果见 `summary.json`。本目录保留压缩后的机器可读汇总、原始失败日志及相关三主题/窄窗口截图；全量驱动记录留在工作区任务缓存，未复制庞大依赖清单进证据目录。

## 最终测试结果

显式选择 30 项：29 项通过、1 项缺夹具失败。驱动自动追加 7 项冒烟：5 项通过、2 项缺夹具失败。合并同一补丁上的 P19 最终复跑后，37 项独立测试为 **34 项通过、3 项缺夹具失败**；不能把该批驱动的退出 1 写成全通过。汇总入口另行退出 0（2/2），`npm run build` 退出 0，内部 `tsc` 与 Vite 均成功。

### 原失败与必要检查

| 测试 | 最终退出码 | 结果 |
| --- | ---: | --- |
| `test-stk-agent-titles-ui.mjs` | 0 | 通过，12503 ms |
| `test-agent-p18-g2-ui.mjs` | 0 | 通过，14400 ms |
| `test-agent-p19-design-ui.mjs` | 0 | 通过，16407 ms |
| `test-image-continuity.mjs` | 0 | 通过，315 ms |
| `test-vector-rebuild-ui.mjs` | 0 | 通过，16889 ms |
| `test-run-task-coverage.mjs` | 0 | 通过，3447 ms |
| `test-canvas-subscription-regressions.mjs`（只选原失败两项） | 0 | 2/2，通过 |
| `npm run build -- --configLoader runner --outDir work/build-cache/stk3-t2/dist` | 0 | 含 tsc；1392 模块，Vite 21.66 秒 |

### 标题搜索命中的完整清单

| 测试 | 最终退出码 | 结果 |
| --- | ---: | --- |
| `test-agent-append-landing-consistency.mjs` | 0 | 通过 |
| `test-agent-canvas-clean.mjs` | 0 | 通过 |
| `test-agent-derived-evidence.mjs` | 0 | 通过 |
| `test-agent-derived-local-chain-cutout-hybrid.mjs` | 0 | 通过 |
| `test-agent-derived-local-chain-video.mjs` | 0 | 通过 |
| `test-agent-derived-local-chain.mjs` | 0 | 通过 |
| `test-agent-derived-plan.mjs` | 0 | 通过 |
| `test-agent-derived-sections.mjs` | 0 | 通过 |
| `test-agent-feed-codex-recovery.mjs` | 0 | 通过 |
| `test-agent-feed-stop-during-continue.mjs` | 0 | 通过 |
| `test-agent-goalrun-history.mjs` | 0 | 通过 |
| `test-agent-media-offline-chain.mjs` | 0 | 通过 |
| `test-agent-p18-g2.mjs` | 0 | 通过 |
| `test-agent-p19-layout.mjs` | 0 | 通过 |
| `test-agent-paid-edits-chain.mjs` | 0 | 通过 |
| `test-agent-paid-enhance-chain.mjs` | 0 | 通过 |
| `test-agent-paid-lighting-chain.mjs` | 0 | 通过 |
| `test-agent-readable-text.mjs` | 0 | 通过 |
| `test-agent-run-feed-delivery-view.mjs` | 1 | 缺历史夹具失败，见下表 |
| `test-agent-run-presentation-ui.mjs` | 0 | 通过 |
| `test-agent-task-display-title.mjs` | 0 | 通过 |
| `test-agent-text-deliverables.mjs` | — | stk3-v2 所属，按边界未运行 |
| `test-agent-user-status.mjs` | 0 | 通过 |
| `test-agent-video-plan-options.mjs` | 0 | 通过 |
| `test-board-agent-cold-storage-ui.mjs` | 0 | 通过 |

### Claude 需要在主仓补跑

| 测试（当前均退出 1） | 缺失夹具（本工作区已核不存在） | 失败证据 |
| --- | --- | --- |
| `test-agent-run-feed-delivery-view.mjs` | `work/agent-runs/20261027-autonomy-native-acceptance/isolated-programmatic-delivery-evidence/work/closed44-evidence-packet.json` | ENOENT；前面的实际卡片/来源/选择检查已执行，到历史证据包读取处失败；[日志](logs/test-agent-run-feed-delivery-view.log) |
| `test-p13-integration-runtime.mjs` | `work/build-cache/parts-fixtures/real-20261106/job.fixture.json` | ENOENT；驱动自动追加的拆件链路冒烟缺真实 job 夹具；[日志](logs/test-p13-integration-runtime.log) |
| `test-vector-parts-vision-runtime.mjs` | `work/build-cache/parts-fixtures/autumn-poster-screenshot.png` | 夹具不存在，浏览器无法解码返回内容，等待面板入口 120000ms 超时；驱动自动追加的视觉部件冒烟；[日志](logs/test-vector-parts-vision-runtime.log) |

补跑应继续用 `--normal`，在主仓真实夹具上运行上述三项；本工作区不跨界补取、不制造替代夹具。没有修改 `scripts/qa/p18-integ-outside.json`，无需增删策略登记。整套回归继续由主仓负责。

### 复跑与截图记录

第一次 37 项验收为 33 通过、4 失败，其中 3 项缺夹具，另 1 项是新增 P19 数组检查误选中“成果”区标题。精确限定为成果卡后，P19 复跑又暴露新增完整原要求检查没有先展开“任务记录”；改为点击真实折叠入口、精确核验三条原要求后，最终 10/10 通过。中间退出码保留在 `summary.json.iterations`，没有以失败样本放宽产品或业务断言。

已目视检查 [云白当前卡片](screenshots/agent-p18-g2-ui/light-collapsed.png)、[深空蓝 360px 窄窗口](screenshots/agent-p18-g2-ui/dark-narrow.png)、[深邃黑旧版展开](screenshots/agent-p18-g2-ui/black-expanded.png)。旧版原稿标签、完整版号和定位按钮均可读；32 张截图及 UI 自身汇总在 `screenshots/`。当前作品分类仍沿用基线逻辑，本任务未改并行 stk3-v2 的文字成品识别。

所有驱动均已返回，脚本的浏览器与服务关闭均已 await；下一个驱动/构建前 3360–3379 的监听数为 0。系统 `Win32_Process` 枚举拒绝访问，未绕过访问限制，也未将其空输出冒报为进程枚举成功。没有使用电脑控制。

## 清理限制

已核验本任务根目录内 11 个新建 dist/Vite 缓存目录，合计 149,376,186 字节（约 142.5 MiB），均不含链接点；计划见 `cleanup-plan.json`。使用原生 PowerShell `Remove-Item -LiteralPath ... -Recurse` 的清理命令在创建进程前被执行策略拒绝（`blocked by policy`），没有执行删除，也没有换工具、命令或权限模式绕过；11 个目录仍存在。保留本轮构建/缓存等待宿主清理，不能声称已释放空间。源码、素材、夹具、测试日志和截图均保留。
