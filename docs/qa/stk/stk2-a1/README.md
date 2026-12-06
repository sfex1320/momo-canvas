# stk2-a1：直达功能与助手提示词

范围：只处理 A1。复用手动创意模板建点、`runFlow`、严格单步运行、本地拆分与原像素检查。不得修改 A2/D/B/C 文件；不调用真实模型、GPU、OCR 或外部编码服务，不提交。

实施与验收清单：

- [x] 短参数 `canvas.run_preset`，本轮附件绑定，API 内联确认和预算，Codex 订阅免确认。
- [x] 表情包/普通模板/本地处理复用原运行器，单次提交、不重试、不换模型；取消和迟到保护。
- [x] 基础提示词和工具目录按需缩短；workflow 补充只接收缺少的素材事实。
- [x] 生成只认本轮附件，保留同一轮新成图接视频；旧 referenceMode 只读兼容。
- [x] 表情提示词 ≤1200 字符、可选主体；卡通本机字体/描边/真实回退；卡片绘画模型选择。
- [x] 品牌块省略空值；同步使用说明。
- [x] 15 项专项脚本、三主题与窄窗口、TypeScript、构建、最后一次静态预检。
- [ ] 完整旧 audit：静态引用缺失的 `src/core/elementFlat.ts`，页面未能加载；未将相关断言记为通过。

## 实现说明

`assistantPreset.ts` 只组织已有入口。原图通过 `ensureAgentConversationAttachments` 入板，表情包调用 `spawnStickerPresetNode`，普通模板调用 `spawnAiPresetNode`，生图通过 `runFlow` 的现有 guard 委托 `runCanvasTaskNode`，以复用原严格提交、预算、用量、取消和保存机制。表情包再调用 `createStickerGroup`，重新读取像素，沿 `inspectAgentCreativePreset` 与 `creativePresetCapability.outputChecks` 验证。

当前 `boardStore.spawnEdit` 明确拒绝 vectorize；本任务禁止修改 boardStore。因此矢量按 `defaultData('vectorize')` + `insertFragment` 铺唯一相连节点，仍交原 `runFlow/runCanvasTaskNode/runVectorize` 执行。没有新增原生/模型执行通道。

本轮来源检查使用字符串引用逐项比较，避免进度更新时反复序列化附件大图。运行及本地检查期间原图、生成设置、生成整图或输出发生变化即取消。

## 断言变更理由

- routing/audit：旧「无附件修改上一张」合同有意改为禁止隐式参考；新断言要求零生图、无参考图并给「编辑这张图/附图」引导，再显式附图才允许编辑。同轮新成图接视频保留。
- sticker-preset：只有表情提示词改为短中文动作和约束；保留旧非表情模板的完整 SHA-256 锁定，以及张数、透明、像素、伪造配字拒绝。增加最长输入 ≤1200、主体、卡通字段传播和伪造样式拒绝。
- image-caption：字体枚举从固定列表扩到安全有界本机字体名，旧不在列表即拒绝改为测量不可用即回退；仍拒绝不安全字体名，新增卡通顺序、加粗描边与实际回退断言。
- sticker-ui：原有配置、拆分、字框外像素、ZIP 顺序和布局断言不变；增加卡片模型切换/透明能力/显式模型落点及卡通配字字段断言。
- conversation-attachments/runtime：模型执行补充不再自动进入 goal；要求污染补充整段丢弃、原话逐字相等，允许缺少的素材事实按原 marker 加入。
- run-task-coverage：只登记新异步入口及继承边界，不减少扫描或断言。
- capability-meta：新增直达工具是有意扩展；旧工具描述/目录仍完整锁定，新增项单独校验，不能混入持久目标总控目录。

## 验证记录

端口排除范围已核对，3020–3039 无保留冲突。所有测试/构建/浏览器缓存均位于本工作区 G 盘；每次只运行一个驱动，普通档，jobs/browserJobs=1。日志、汇总和截图在同目录或文中注明的证据子目录；最终结果见 summary.json。

初测：`test-agent-run-preset.mjs` 12/12，退出码 0，模型边界离线打桩，透明9格+本地配字、键色16格、普通宫格各 1 次生图；取消/删除/改源/切板后的迟到响应无新表情组。真实付费模型与“两分钟”耗时未测试。

## 跨任务衔接

不改 `AgentPanel.tsx/agent.css/agentStore.ts`。直达结果使用既有 `AgentResult`（src 对应原画布节点）显示缩略图和真实说明；现有卡片已能判定在画布。第二波 B 需将原「已在画布」按钮接为「定位到画布」，本任务不越界修改面板。

主仓需补跑合并后的整套回归，以及按用户另行授权的真实模型时长/视觉验收、桌面本机字体枚举与原生放大/矢量。离线图片检查不代表角色与表情语义已通过视觉审阅。

## 最终实测

- 固定同一内置工具目录、无联网/动态 MCP、无原任务与待审提案时，真实构造函数输出的完整系统词为 **18007 → 2765 字符**；基础段运行时为 **8729 → 1697**（原 CRLF 源文字面量 8787）。原任务和品牌排版按需展开的长度一并记录于 [metrics.json](metrics.json)。这些值不包含对话消息正文；真实旧任务上下文长度随任务变化。
- 表情提示词使用同样 Q 版画风：9 个 **2134 → 292**，16 个 **2863 → 335**；新稿另含主体特征。满长度风格、主体与逐格动作的上界实测分别为 **713/1022**，均低于 1200。非表情模板原 SHA-256 断言不变并通过。
- 直达成功路径：助手引擎路由测试为 **1 次对话**，真实附件/建点/本地拆分与检查路径为 **1 次生图**；末尾无模型总结。两端为离线模型边界，未声称真实模型耗时或语义路由已验收。直达脚本最终 **13/13**。
- 卡片界面 **10/10**；30 张三主题及宽窄窗口截图已保存。表情配字实际测量、渲染并记录 **HYDaBaiTu**；桌面字体枚举本身未运行。配字单元最终 **165** 条断言。
- 新增异步入口登记通过：**2102** 个异步入口、270 个长任务标记/记录、36 个 beginTask 与 8 类重开映射。
- TypeScript 与生产构建退出 **0**；构建保留原有混合静态/动态导入与包体提示，没有调整门槛。
- 最后仅运行一次 `--bundle-check`：退出 **0**，10 项可还原入口通过、0 失败、4 项动态入口不支持静态还原，另有 4 项部分覆盖。4 项不支持的入口均已有上述实际专项执行，不将预检当业务验收。

完整文件清单见 [changed-files.txt](changed-files.txt)，每个源文件 SHA-256、各项退出码及限制见 [summary.json](summary.json)。

## 补充断言与边界说明

- 品牌测试要求所有空值原样返回原提示词；只填名称时保留真实名称；部分填写时仅出现实际标准色/字体/规则/禁用项，内部空白行与“当前画布/沿用参考”等占位内容均不补写。
- 本地字体清单合并名称别名，只显示一次并优先保留实测可用的名称；单元增加唯一性断言。主动选普通字体时，不得谎称“未找到卡通字体”；新增精确字体与 fallback=false 断言。
- derived-caption 新合同：未知但安全的本机字体名允许实测回退，危险字体字符串仍拒绝；完整 schema 必须恰好多出 captionStyle，并继续逐字段等于共享 schema。重新渲染、文字框外一像素保护、伪造框内像素/尺寸/张数等旧断言未放宽。
- 直达取消测试新增等待期间修改宽高/质量，迟到响应仍不得产生表情组或成功说明。配置检查只序列化短参数和连接，不反复序列化图片编码。
- 首轮卡片测试的两次失败来自测试定位：ModelPicker 的可访问名称包含当前选项及服务商说明。改为在“绘画模型”分组内选择触发按钮，再按精确模型名前缀选项；仍严格要求显式模型写入节点、透明能力随选择改变。
- 附件专项首次失败为基线新增 callLimits 只读 import 未进入测试白名单。接入真实纯函数实现后 16/16；执行边界继续拒绝。

## 最终退出码

| 检查 | 退出码 |
| --- | --- |
| test-agent-action-validation-feedback.mjs | 0 |
| test-agent-conversation-attachments.mjs | 0 |
| test-agent-conversation-runtime.mjs | 0 |
| test-agent-conversation-ui.mjs | 0 |
| test-agent-derived-caption.mjs | 0 |
| test-agent-routing.mjs | 0 |
| test-agent-run-preset.mjs | 0 |
| test-agent-schema-regex-support.mjs | 0 |
| test-agent-sticker-preset.mjs | 0 |
| test-agent-workflow-goal.mjs | 0 |
| test-capability-meta.mjs | 0 |
| test-image-caption-ui.mjs | 0 |
| test-image-caption.mjs | 0 |
| test-run-task-coverage.mjs | 0 |
| test-sticker-ui.mjs | 0 |
| tsc（随最终 npm build） | 0 |
| npm build | 0 |
| bundle-check（10 通过、4 动态不支持） | 0 |
| 完整旧 browser audit | 1，缺 elementFlat.ts，断言未执行 |

## 清理结果

验收证据约 2.46 MB，低于 20 MB。清理本任务生成目录的 PowerShell 请求被自动审批拒绝，工具仅返回 `blocked by policy`，因此清理未执行，释放空间为 0。未换用其他命令或工具绕过；构建、浏览器、测试缓存及临时记录保留在 `G:/Project/momo-wt/stk2-a1/work/build-cache/stk2-a1`。未修改、删除或安装根 node_modules。详见 [cleanup.json](cleanup.json)。

## 工具索引补丁

- 普通文字、无原任务或待审提案时，助手仍展示当前可调用能力的逐行极简索引（含动态注册的 MCP）；仅原允许的两个工具展示已有完整说明。ComfyUI 的运行和查询工具提供明确的短用途，其余用途取能力描述首句并截短。目录仍沿用原可调用能力过滤与原确认、预算和执行闸门。
- 已调用的工具在同一助手轮次的下一次模型请求中展开其真实输入 schema。MCP 适配器只检查参数对象，不保证服务器错误附带完整参数，因此不能只依赖报错。对于首次未展开的提案/采用工具，纯参数校验失败且尚未执行时允许补正；事务执行失败、已展开工具错误和直达功能仍保留原停止规则。
- 与 A1 相同口径，固定真实内置目录、无联网、无动态 MCP、无原任务和待审提案，完整系统词（含两个空上下文）**2765 → 3960 字符，增加 1195**，不超过 1200；构造函数本体为 3912 字符。动态 MCP 数量和描述会另行增加长度。离线断言逐项核查所有可调用工具，验证 MCP 与 ComfyUI 的用途和初始未展开参数，以及调用后的 schema。
- 按题目原命令运行过一次普通档驱动；五项指定测试均通过，但驱动额外加入链路冒烟，合计 **12 通过、2 失败、0 未执行，退出码 1**：`test-p13-integration-runtime.mjs` 缺少 `work/build-cache/parts-fixtures/real-20261106/job.fixture.json`；`test-vector-parts-vision-runtime.mjs` 所需 `work/build-cache/parts-fixtures/autumn-poster-screenshot.png` 不存在，页面图片解码失败并等待超时。两项额外冒烟不记为通过，没有从工作区外复制夹具。此轮驱动在最后的小范围参数反馈补丁之前运行。
- 最终版本在同端口、单驱动、无缓存下，以 `--normal --outside-only --skip-build` 限定题目五项重新运行，**5 通过、0 失败、退出码 0**；该限定避免重复运行前述缺夹具冒烟。针对工具分支 AST 抽取及原组事务，额外运行 `test-agent-group-reference-replacement.mjs`，**11/11 通过**。最终 `npx tsc --noEmit` **退出码 0**；npm 提示现有环境配置 `store-dir` 未识别。
- 验证使用离线模型/MCP 边界，没有调用真实 MCP 服务器、付费模型或 GPU；不代表真实模型的语义路由已验证。界面无变化，本次只调整助手内部目录和参数反馈。测试、构建缓存及临时文件位于本工作区 G 盘。

```json
{
  "baseline_system_chars": 2765,
  "final_system_chars": 3960,
  "delta_chars": 1195,
  "requested_driver": {
    "passed": 12,
    "failed": 2,
    "not_run": 0,
    "exit": 1
  },
  "final_targeted": {
    "passed": 5,
    "failed": 0,
    "not_run": 0,
    "cached": 0,
    "exit": 0
  },
  "group_reference": {
    "passed": 11,
    "failed": 0,
    "exit": 0
  },
  "typescript": {
    "exit": 0
  }
}
```

清理：本轮临时目录 `work/build-cache/stk2-a1fix` 已核对为工作区内真实路径，无重解析点；清理前为 3079 个文件、271346915 字节。自动审批拒绝了递归清理请求，返回 `blocked by policy`，因此目录保留、释放 0 字节，未更换工具或命令绕过。根 `node_modules` 清理前后均为 27 项。
