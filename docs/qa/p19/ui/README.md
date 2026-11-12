# P19-ui：看得懂的创作助手

按本次工作区 G:/Project/momo-wt/p19-ui 和用户规格实施。没有提交或推送，没有修改 Rust、Runtime 状态机、授权、预算、模型配置或依赖，没有启动/重启 MOMO，没有外部编码服务、真实模型请求或 AppData 读写。

## 实现

- 任务卡、关联消息和“此前任务”统一 14px 左右留白；历史入口改为淡分隔行。
- 任务卡按目标、状态、计划、成果、一句话说明、原操作按钮、详细记录排列。目标保留原文并最多两行，悬停看全文；任务行点击仍定位原节点。
- 计划取真实节点的结果尺寸、路径数、实际用时和已有进度，不把请求宽高当输出。没有百分比时使用不确定进度条。
- 图片采用当前选中结果，矢量采用当前 SVG，视频复用 VideoThumb 封面。预览只定位，不触发生成；旧版不拿当前节点的新封面冒充旧封面。
- 原摘要、交付要求和内部 id、执行/归档计数、全部事件、轮次、原始错误、质量说明、分区信息、旧版本和原 Codex 恢复诊断均保留在“详细记录”。恢复控件的按钮、aria-label 和执行逻辑不变。
- 持久目标仍只认 goalSupervisor.phase=completed 为完成，不能把所有执行项成功当作目标完成。旧固定计划沿用原执行完成含义。
- 完成后计划自动收起，成果保持展开；运行中即使手动开合过计划，完成转换仍自动收起。
- 思考仅在本轮只有 reasoning、尚无正文时自动展开并跟随新内容滚动；正文开始或本轮结束后自动收起。步骤结束收起，有失败时只默认展开失败行。手动展开/收起优先，状态不写入对话；重新挂载的历史轮次默认收起。
- “已选 N 个节点”只统计带图片的所选节点；“作为参考”显式复用 canvasReferenceImages，支持组和去重，沿用原最多六张限制，不改变 Runtime 的选择处理。
- 已保存的旧停止气泡通过固定前缀在展示时转换；普通创作正文和保存数据不改写。

### 长记录的真实能力边界

当前 resumeAgentPersistentGoal 只有原状态校验与续做，没有通用自动整理/压缩步骤。本轮只允许改展示，因此没有承诺“点继续会先整理记录”。实际提示为记录太长、保留成果、拆小剩余任务，并说明直接继续仍可能遇到相同限制。原错误全文保留在详情。

## 改动文件

| 文件 | 内容 |
| --- | --- |
| src/modules/agent/AgentPanel.tsx | 当前轮次识别、自动过程展示、旧气泡展示转换、所选图片参考入口 |
| src/modules/agent/AgentRunFeed.tsx | 任务卡重排、普通话状态、详细记录、原操作入口保留 |
| src/modules/agent/agentRunPresentation.ts | 只读计划指标与统一媒体预览投影，原交付/来源/旧版校验保留 |
| src/modules/agent/agent.css、autonomous.css | 对齐、状态、计划、成果网格和窄面板样式，颜色使用现有令牌 |
| src/modules/agent/agentUserStatus.ts（新增） | 纯文案映射、严格完成状态、旧固定停止消息转换 |
| src/modules/agent/AgentMessageProcess.tsx（新增） | 思考和步骤的本地折叠状态与用时 |
| src/modules/agent/AgentRunPlan.tsx（新增） | 计划清单、真实指标、点击定位和自动收起 |
| src/modules/agent/AgentRunMedia.tsx（新增） | 图片/矢量/视频封面和真实尺寸展示 |
| src/core/agentEngine.ts | 仅 491–494 行附近的完成/停止文案及纯展示 helper 调用 |
| scripts/test-agent-conversation-ui.mjs | ready 旧断言纠正，防重、任务/预算不变验证，媒体展示桩 |
| scripts/test-agent-feed-codex-recovery.mjs | 展示桩、新 plan 字段；新增恢复控件位于默认收起详情内的断言 |
| scripts/test-agent-feed-stop-during-continue.mjs | 仅补展示桩和新 plan 字段 |
| scripts/test-agent-p18-g2-ui.mjs | 旧版定位前展开详细记录，原数量、定位、三主题与窄窗口断言保留 |
| scripts/test-agent-user-status.mjs（新增） | 41 条停止/阻断原因、旧气泡、完成语义和确认状态，共 51 项检查 |
| scripts/test-agent-run-presentation-ui.mjs（新增） | 6 组真实投影检查，含 5 个只在内存内的回退变异 |
| scripts/test-agent-p19-design-ui.mjs（新增） | 8 组真实浏览器组件行为、三主题截图、360px 检查和禁网 |
| scripts/qa/agent-p19-design-ui.html、agent-p19-design-ui.tsx（新增） | 真实组件/Store 的受控离线浏览器夹具 |
| docs/使用说明/MOMO创作助手-使用说明.md（新增） | 看进度、判断完成、处理停止、过程收起与所选参考 |
| docs/使用说明/MOMO自主创作-分区与版本.md | 更新成果、旧版本及长记录诊断所在位置 |
| docs/qa/p19/ui/ | 本记录、汇总 JSON、日志与截图 |

## 验证结果

全部构建和临时目录在本工作区 work/build-cache/p19-ui，QA 使用 1940–1959；最终并行驱动使用 1940–1951。没有运行整套业务回归或真实显卡、ComfyUI、OCR/Python、网络、付费模型及原生 GUI 测试。

| 命令/检查 | 退出码 | 结果 |
| --- | --- | --- |
| 原 test-agent-conversation-ui.mjs | 1 | 基线 7/8，唯一失败是自主 ready 状态的过时断言 |
| 新停止文案测试在未实现时 | 1 | 正确捕获缺少普通话模块；后续旧气泡、无问题的计划确认也各自先复现失败 |
| 新浏览器测试在基线时 | 1 | 6 组目标行为失败，禁网/异常检查通过，对齐差 -14px |
| 最终相关 Agent 驱动 | 0 | 14/14 文件通过，0 业务失败，见 final-tests/summary.json |
| test-agent-conversation-ui.mjs | 0 | 8/8，原 ready 路径强化后通过 |
| test-agent-user-status.mjs | 0 | 51 项检查，原文仍可查看，未知原因给下一步 |
| test-agent-run-presentation-ui.mjs | 0 | 6/6，真实尺寸/路径/时间/进度、媒体来源、只读和定位安全 |
| presentation --mutation-check | 0 | 5 种内存回退均被相同断言捕获，没有写产品源码 |
| test-agent-p19-design-ui.mjs | 0 | 8/8，15 张新增截图，0 页面错误、0 外部请求 |
| test-agent-p18-g2-ui.mjs | 0 | 原旧版数量/定位、三主题、360px 和一次撤销检查通过 |
| 恢复诊断折叠回归 | 1→0 | 新增断言先抓到控件在详情外，移入后通过；原恢复筛选与继续门禁全保留 |
| npx tsc --noEmit | 0 | 类型检查通过；最终构建也重新执行 tsc |
| npm run build -- --configLoader runner --outDir work/build-cache/p19-ui/dist | 0 | 最终源码构建通过，Vite 36.68 秒；保留原大 chunk 警告 |
| node scripts/run-p13-integ.mjs --bundle-check | 0 | 482 通过、0 失败、182 无法静态覆盖、79 部分覆盖；冷跑 43.6 分钟，不等同于业务断言通过 |
| git diff --check | 0 | 无空白错误 |

最终 14 个文件：test-agent-agui、test-agent-canvas-execution-chat-ui、test-agent-conversation-ui、test-agent-feed-codex-recovery、test-agent-feed-cost-consent、test-agent-feed-stop-during-continue、test-agent-goal-integration、test-agent-goal-known-stop-resume、test-agent-p18-g2-ui、test-agent-p19-design-ui、test-agent-persistent-conversation-continue、test-agent-ready-run-continuation、test-agent-run-presentation-ui、test-agent-user-status（均为 .mjs）。

## 对齐与截图

| 面板 | 基线：气泡 / 任务卡 / 历史左边缘 | 最终 | 最大差 |
| --- | --- | --- | --- |
| 400px（840px 测试窗口） | 235 / 221 / 221px | 235 / 235 / 235px | 14→0px |
| 360px | 15 / 1 / 1px | 15 / 15 / 15px | 14→0px |

展开历史中的卡片也为 0px；document、panel 和消息区均无横向溢出。测量门槛始终为 ≤1px。

新增截图位于 design-ui/：light、dark、black 各有 running、completed、paused、failed，另有各主题 narrow-360，共 15 张，合计 1,065,358 字节。final-g2/ 另保留原测试的 7 张截图。三主题使用实际主题令牌并核对计算色值不同，不是只改标签。

## 修改旧断言与测试桩的理由

1. conversation-ui 的第 7 项原断言禁止 autonomous+ready 显示继续按钮，但原 AgentRunFeed 的 resumable 已允许 ready，test-agent-ready-run-continuation 专门要求局部采用后可以继续。改为按钮必须存在且 enabled，双击仅一次原 execute，tasks 和 limits 不变；running 不能继续、必须能停止的检查保留。这是纠正冲突合同，没有放宽执行或预算检查。
2. g2-ui 的旧版本现在处于用户明确要求的“详细记录”内，因此增加先展开外层并断言 open。当前 3 项、旧版 3 项、原 aria-label、旧版定位、一次撤销、三主题和窄窗口全部保持原强度。
3. 新封面组件需要 VideoThumb/useVideoDims，几个隔离 harness 原来只桩 Thumb，新依赖会错误加载真实 UI Store。仅增加不做 IO 的展示桩，并补 plan:[] 新投影字段；没有桩掉继续、停止、授权或恢复逻辑。恢复测试另增加默认收起与嵌套位置断言。
4. “成果与全文”可见标题改为“成果”，原 aria-label=成果与全文、定位成果/派生成果 aria-label、继续任务、停止任务、费用授权及恢复按钮原标签均保留。没有删除原正文、旧版本或交付表断言。

## 仍缺少历史夹具的四项

这四项实际退出码为 1，均在读取夹具时报 ENOENT，尚未进入业务断言；未伪造、替换或降低测试。当前只读副本只有 work/build-cache/agent-native-fixtures/{agent-runtime.json,comfy-templates.json}，不能代替指定历史快照。

| 测试 | 首个缺失路径（相对本工作区） |
| --- | --- |
| test-agent-run-feed-delivery-view.mjs | work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-bounded-layout-native-stopped-final.json |
| test-agent-feed-known-preflight.mjs | work/agent-runs/20261027-autonomy-native-acceptance/run-boot8-before-continuation.json |
| test-agent-design-delivery-lifecycle.mjs | work/agent-runs/20261025-design-conversation/variant-native-resumed/normal-reopen-state.json |
| test-agent-goal-decision-abandon.mjs | work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run8-decision-cancel.json |

Claude 需在主仓恢复完整历史夹具后补跑以上四项；delivery-view 还会读取同一历史目录下的 closed44 证据包。新展示投影单测及受控组件测试只补充验证新 UI，不替代这些历史验收。也不扩展 P18 关于真实目标最后 complete 尚未走通的结论。

## 登记与证据管理

未修改 scripts/qa/p18-integ-outside.json 或 p13-integ-policy.mjs。最终驱动报告 test-agent-conversation-ui.mjs“预期失败已通过”，请 Claude 合并时删除这一条旧预期失败登记：冲突断言已明确纠正，8/8 真实通过。四项缺夹具应恢复夹具后补跑，不应当作产品通过或静默排除。

完整调度报表已保存在本工作区 G 盘缓存 raw-reports/，QA 目录中仅写可核对的精简汇总（每项命令、退出码、时间、端口、脚本 SHA 和完整原报表 SHA/路径），不丢失测试结果或改变状态。测试生成的 actual-components.mjs 保留原样。

自动审批审查拒绝了删除这些生成文件的清理操作，返回理由只有 blocked by policy；未换工具或命令绕过删除。故本轮缓存、dist、静态预检目录和三个生成展示包保留，清理释放空间为 0。请 Claude 在允许清理的环境中按本轮目录处理；node_modules、只读夹具和共享增量缓存未动。最终证据体积、静态预检统计与汇总见 summary.json。

新增 presentation 测试在全量预检启动后加入，另做针对性 bundle-check：退出 0，1 项通过、0 失败、1 项部分覆盖，1.397 秒。聚合回归后仅补未知英文句号的分句检查与视频封面悬停尺寸标签；最终 51 项文案单测及最终含 tsc 的构建已复核，其他已通过执行/授权路径不变。

需由允许清理的环境处理的生成包：

- baseline-conversation/conversation-ui-UrRB2o/actual-components.mjs
- conversation-updated/conversation-ui-jWJgPp/actual-components.mjs
- final-conversation/conversation-ui-sZsAkq/actual-components.mjs

以上均相对本 QA 目录，删除尝试已被审批审查拦截，本轮保留原样。G 盘 work/build-cache/p19-ui 也仍保留，未尝试另一种删除方式。

最终汇总：summary.json。证据 17,236,706 字节（低于 20,000,000 字节）；本轮 G 盘保留缓存 86,619,650 字节，清理释放 0。全部验证进程已结束，未启动或重启 MOMO。

## 审查修正

本次 uifix 延续上述 P19-ui 改动。上文保留为上一轮历史记录，以下为本次复核；完整结果见 [uifix 汇总](../uifix/summary.json)。

- 计划投影仅在任务为 `succeeded` 时给出尺寸、路径数或用时；只有 `running` 提供进度百分比。待做、失败、受阻和返工等状态不再把节点保留的旧图、旧路径数、旧用时当成本轮产物指标。进行中有百分比时显示确定进度条，未知时保持不确定进度条。
- 尺寸角标沿用画布角标的 `--bg-app`、`--text-1`、`--r-sm` 等令牌，使用不透明底色、11px 字号和 600 字重，在缩略图框内右下角用 `--sp-2` 留白。此前 `--bg-panel` 未定义，计算背景实际为透明；离框右/下边缘从 4px 增至 9px（含 1px 边框）。
- 纯文案模块迁到 `src/core/agentRuntime/agentUserStatus.ts`，只引用核心共享类型，以最小结构类型接收展示数据；不引用 UI 类型、Store 或 React。引擎、面板、任务卡、投影和测试统一引用新位置。

源码改动：`src/core/agentEngine.ts`、`src/core/agentRuntime/agentUserStatus.ts`（由原界面目录迁入）、`src/modules/agent/{AgentPanel.tsx,AgentRunFeed.tsx,agentRunPresentation.ts,autonomous.css}`。更新三份指定测试、`docs/使用说明/MOMO创作助手-使用说明.md`，并覆盖本目录 `design-ui/` 的 15 张截图与浏览器汇总。保留上一轮其余六份已跟踪 diff，原有 CRLF/LF 未改变。

### 对比度实测

浏览器读取实际计算颜色，经 Canvas 取得 RGBA，再按 sRGB 相对亮度公式计算；三主题、400px/360px 面板的全部角标分别校验。文字及底色 Alpha 均为 255，对比度门槛保持 ≥4.5:1。

| 主题 | 文字 | 不透明底色 | 对比度 |
| --- | --- | --- | --- |
| 云白 | rgb(28, 35, 51) | rgb(232, 234, 239) | 13.04:1 |
| 深空蓝 | rgb(233, 238, 252) | rgb(22, 31, 54) | 14.10:1 |
| 深邃黑 | rgb(226, 228, 231) | rgb(17, 18, 19) | 14.72:1 |

截图为三主题 × running/completed/paused/failed 共 12 张，加各主题 narrow-360 共 3 张，合计 1,045,889 字节。无页面错误或外部请求；消息/任务/历史入口最大左边缘差仍为 0px，无横向溢出。已目视复核深空蓝运行态、深邃黑失败态和云白 360px。

### 新断言及理由

1. 文案测试从核心路径加载，校验四个调用方使用同一个核心模块；新增待做、进行中、失败和带旧成功记录的返工状态，防止旧成果让主状态冒充完成。原 51 项检查保留，新增后 68 项。
2. 展示投影新增 9 种未完成状态 × 图片/矢量/文字共 27 个组合，均带旧尺寸、路径数和用时；保留成功行指标、来源、只读、定位和进度边界断言。第六种内存变异移除成功状态限制，必须被同一断言捕获；原五种变异保持，共 7/7 组通过。
3. 浏览器新增待做、进行中、失败、返工及未知百分比检查，覆盖行内、悬停提示、进度条和当前成果列表；新增三主题/两种宽度的颜色、透明度、对比度和框内留白断言。原八组检查保持，新增后 10/10。

新断言在修复前已失败：待做行误显示 `3840×3840`、角标背景 Alpha=0、新核心路径不存在。没有放宽断言、调整原超时或修改预期失败/排除登记。红灯、最终结果、原始日志和完整报告压缩副本均在 [uifix 证据](../uifix/README.md)。

### 本次验收

首轮聚合退出 1：13/14 叶子测试通过，`test-agent-p18-g2-ui.mjs` 的 `page.goto` 等待 `domcontentloaded` 触发原 30000ms 超时，尚未进入业务断言。保持产品源码、脚本和断言不变，单项复跑退出 0，原旧版数量/定位、三主题、360px 和一次撤销均通过。首轮失败记录保留，没有把该聚合命令写成退出 0；最终 14 个文件都取得退出 0。

| 测试文件 | 退出码（首轮 → 复跑） |
| --- | --- |
| test-agent-agui.mjs | 0 |
| test-agent-canvas-execution-chat-ui.mjs | 0 |
| test-agent-conversation-ui.mjs | 0 |
| test-agent-feed-codex-recovery.mjs | 0 |
| test-agent-feed-cost-consent.mjs | 0 |
| test-agent-feed-stop-during-continue.mjs | 0 |
| test-agent-goal-integration.mjs | 0 |
| test-agent-goal-known-stop-resume.mjs | 0 |
| test-agent-p18-g2-ui.mjs | 1 → 0 |
| test-agent-p19-design-ui.mjs | 0 |
| test-agent-persistent-conversation-continue.mjs | 0 |
| test-agent-ready-run-continuation.mjs | 0 |
| test-agent-run-presentation-ui.mjs | 0 |
| test-agent-user-status.mjs | 0 |

| 检查 | 退出码 | 结果 |
| --- | --- | --- |
| `npx tsc --noEmit` | 0 | 类型检查通过 |
| `npm run build -- --configLoader runner --outDir work/build-cache/p19-uifix/dist` | 0 | 正式构建通过，保留现有大 chunk 警告；244.6 秒 |
| `node scripts/run-p13-integ.mjs --bundle-check` | 0 | 483 打包通过、0 失败、182 无法静态覆盖、79 部分覆盖；22.88 分钟；不等同业务断言通过 |

构建、测试和临时文件均在本工作区 `work/build-cache/p19-uifix/`，端口仅用 1940–1959。未跑整套业务回归、原生 GUI 或真实 GPU/ComfyUI/OCR/Python/网络/付费模型验收；上一轮四项缺历史夹具验收仍需 Claude 在主仓恢复夹具后补跑。本次不扩展 P18 对真实目标最后 complete 的结论。未提交、推送、修改 Rust/依赖、读取用户 AppData 或启动/重启 MOMO。旧 conversation-ui 预期失败登记仍由 Claude 合并时移除。

本次清理：自动审批审查拒绝递归清理本轮 G 盘缓存，返回理由仅为 `blocked by policy`，命令未启动。没有改用其他工具/命令删除，释放 0 字节；保留缓存 145,722,929 字节。归档证据及测试结果仍完整，详见 [清理记录](../uifix/cleanup.json)。
