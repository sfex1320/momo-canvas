# P19 actvalid

基线：`6c14c6539d9aecb8a0726b50515a3d5d2011093d`（snap15）；工作区 `G:/Project/momo-wt/p19-actvalid`。未提交、未推送。

## 改动与结果

`parseActionObject` 已能读出两次 T22 回复，但旧 `normalizeAgentAction` 仅返回 null，循环将字段失败误记为 JSON 错误。现在设计合同及动作协议提供 `{value}|{issue}`，旧 normalize 直接使用相同判定，字段原因回注给当前模型。没有新增第二套校验规则，没有自动补造字段，也没有放宽合同。

- `src/core/agentRuntime/designRequest.ts`：只读返回第一条失败规则，旧两个 normalize 接口、深复制与历史接受范围保留。
- `src/core/agentProtocol.ts`：动作归一化和失败原因共用实现，原别名、可选字段过滤及数字转换保持。
- `src/core/agentEngine.ts`：解析不出对象沿原 JSON 纠错；已解析对象的字段失败给出规则。两类合计最多纠错一次，使用原模型、取消信号和 12 轮上限。正文及过程区分参数和格式，原文与原因留在折叠的「详细记录」。仅修改下列一行设计提示。
- `scripts/test-agent-action-validation-feedback.mjs`、`scripts/fixtures/agent-action-t22-validation.json`：两次脱敏真实回复回放、补全后原 Runtime 建任务、两次拒绝、混合失败、停止、防额外请求、保存恢复与四张截图。
- `scripts/test-agent-design-validation-rules.mjs`、`scripts/fixtures/agent-design-validation-cases.mjs`：101 个拒绝样例、15 个合法边界和 3 个行为/样例自检；用 git show 动态打包快照原实现，逐个对照归一化结果，不复制旧生产规则。
- `scripts/test-agent-runtime-conversation-guards.mjs`：只补接真实 `agentQualityReportText`，原断言全部保留。
- `docs/使用说明/MOMO创作助手-使用说明.md`：补充自动纠错的入口、过程、失败及详细记录说明。

历史消息保存结构、持久设计任务及其读取模块均未改变；既有设计回归包含旧任务 continue 和冷读准备。现有文件仍用 Windows 工作树的 CRLF。

## 前后回放

| 路径 | 修改前 | 修改后 |
| --- | --- | --- |
| T22 两次都缺 fixtureLabel | 两次助手请求；过程「回复格式仍有误」，正文「回复格式有误」 | 两次助手请求；过程「任务参数仍不完整」，正文「任务参数不完整，未能建立任务」；详细记录各留原文及同一具体原因 |
| 两条原回复分别在第二次补字段 | 通用纠错错误地称「不是合法的 JSON 动作」 | 纠错包含 fixtureLabel 规则原文；每例助手 2 次、原规划 1 次，建立 1 个 ready workflow，合同保留 fixtureLabel |
| 真正非 JSON / 尾随括号 | 原 actparse 路径 | 指定 actparse 回归通过，普通文字/能力兜底/轮次上限/取消规则保留 |

具体原因原文：

> design.input.fixture 为 true 时必须同时提供 fixtureLabel 字段，值与 requiredCopy 中样稿标识那条的 text 逐字相同

真实原记录 `work/build-cache/p19-actvalid/real/t22-format-error.json` 只读。入库夹具精简 goal，替换上下文句柄和资产 ID；两份合同的所有字段及缺失独立 fixtureLabel 的事实保留。浏览器测试仅隔离模型传输、原生环境/字体和原生来源副本保存；来源读取/领取、协议、对话、Runtime 规划、落节点、消息保存和 UI 均使用实际实现。不冒充真实模型修复或原生渲染完成。

## 原因覆盖范围

| 范围 | 原因粒度 |
| --- | --- |
| design 与 design.input | 普通对象、允许字段、句柄 ID；文案数组/项/ID/文本类型、空白、长度、控制字符、字号有限性与范围、ID 唯一；素材数量/项/ID/role/唯一/Logo 与主图；四比例顺序、各维类型/整数/范围/面积、safePx、bleedPx、唯一；字体数组/项/长度/控制字符/唯一；fixture 类型及标签类型/长度/精确匹配/非样稿禁标签 |
| workflow | operation、runId、taskId、questionId、goal、design 使用范围及允许字段；variantId 格式/适用操作/互斥/允许字段 |
| search / web_search | 缺少或类型/空值不正确的 query（保留 arguments.query） |
| ask | question 必须是字符串；原 options 过滤与截断保留 |
| image / edit / video | prompt 必须是非空字符串；原可选数字/画幅/引用转换保留 |
| tool / use_tool | tool 为非空能力 ID 字符串（保留 name 别名）；能力自身 args 的业务校验仍走原执行入口 |
| reply | text 必须是字符串（空串按原规则接受） |
| repair / 未知动作 | repair 只提供组合规则说明，不细分每个正文路径错误；未知/缺少 action 给出通用动作选择说明 |

可独立的反例只破坏所报规则，尺寸类型及非整数反例另有比例乘积自检。以下规则有不可消除的前提重叠：父级结构非法时子字段规则尚无读取前提；至少两项素材由同时含 Logo/主图两种角色蕴含；四比例中 height>8192 即使取最窄 2:5 也会同时超 2400 万像素；缺失/非字符串/空 fixtureLabel 无法同时匹配合法非空文案。分别按原校验次序检查首错，没有为制造孤立样例改规则。

## 审查后提示词小修（2026-11-12）

主示例已恢复为非样稿：requiredCopy 只展示原文占位的一条 brand 文案，fixture:false，不带 fixtureLabel。紧接一句使用占位文字解释：仅在用户明确说明样稿/测试稿时使用 fixture:true 和独立 fixtureLabel，标识必须来自用户或选中原稿，并与 requiredCopy 中对应 text 逐字一致。下方「修改后」代码块已逐字替换为当前提示。生产文件只改此一行，校验与纠错代码未改。

本次修改 src/core/agentEngine.ts、scripts/test-agent-action-validation-feedback.mjs、本 README 及 review-fix/ 验证证据。

测试断言调整理由：旧 fixture:true / 具体标签文案断言改为 fixture:false、无 fixtureLabel、requiredCopy 精确只有原文占位的一条；保留 T22 实际样稿修复后合同仍含真实标签的断言，覆盖两种用途。示例提取以对象结束后的句号为界，兼容紧接的条件说明；仍实际解析完整对象。新增条件说明使用占位文字及整份实际请求系统提示不含具体验收样稿文案的断言。

先更新测试，在旧提示下两条 T22 回放均因 true !== false 失败（退出 1）；修改提示后四项测试与 tsc 全部退出 0。详见 [最新汇总](review-fix/summary.json)。

| 本次复跑 | 退出码 | 结果 |
| --- | --- | --- |
| `node scripts/test-agent-action-validation-feedback.mjs` | 0 | 11 通过，0 失败 |
| `node scripts/test-agent-design-validation-rules.mjs` | 0 | 119 通过，0 失败 |
| `node scripts/test-agent-action-parse-trailing.mjs` | 0 | 21 通过，0 失败 |
| `node scripts/test-agent-runtime-conversation-guards.mjs` | 0 | 17 通过，0 失败 |
| `npx tsc --noEmit` | 0 | 通过 |

本次未重复构建、bundle-check、整套回归或真实模型；首轮这些检查的范围与限制见下文。

## 首轮验证（审查小修前）

| 命令 / 测试 | 退出码 | 结果 |
| --- | --- | --- |
| `node scripts/test-agent-action-validation-feedback.mjs` | 0 | 11 通过，0 失败 |
| `node scripts/test-agent-design-validation-rules.mjs` | 0 | 119 通过，0 失败 |
| `test-agent-action-parse-trailing.mjs` | 0 | 28788 ms |
| `test-agent-conversation-design.mjs` | 0 | 1719 ms |
| `test-agent-conversation-ui.mjs` | 0 | 1722 ms |
| `test-agent-design-context-dataurl.mjs` | 0 | 390 ms |
| `test-agent-routing.mjs` | 0 | 470 ms |
| `test-agent-runtime-conversation-guards.mjs` | 0 | 1547 ms |
| `npx tsc --noEmit` | 0 | 通过 |
| `npm run build -- --configLoader runner --outDir work/build-cache/p19-actvalid/dist` | 0 | 通过 |

打包预检 `node scripts/run-p13-integ.mjs --bundle-check` 退出 0：567 项通过、0 失败、182 项 unsupported、91 项 partial，耗时 474102 ms。完整家族范围仅做打包预检，没有执行整套业务回归；unsupported/partial 不能当作业务测试通过。详见 bundle-check-results.json。

初次红测（退出 1）复现了参数误报、纠错原因错误及缺少只读原因 API。成功路径夹具最初还缺少文案输入/原生保存隔离，已补全夹具而非改弱断言。设计规则红测退出 1，最终 119/119 退出 0。

指定回归首轮 5 项通过，guards 16/17（退出 1，缺少 agentQualityReportText）。guards 所读 6 个产品源文件按 Git 规范化换行后与快照逐字节一致（Git 为 LF，Windows 工作树为 CRLF）（见 guards-baseline.json），属于快照测试装载依赖缺失；补接真实纯函数后 17/17 退出 0。未修改任何已有断言、门槛或预期失败登记，毋须增删 p18-integ-outside.json。

复跑环境（PowerShell，所有临时路径在当前工作区 G 盘）：

```powershell
$taskTemp = Join-Path (Get-Location) "work/build-cache/p19-actvalid"
$env:TEMP = $env:TMP = $env:TMPDIR = $taskTemp
$env:MOMO_QA_PORT = "2700"
$env:MOMO_QA_PORT_START = "2700"
$env:MOMO_QA_PORT_END = "2719"
$env:MOMO_QA_CACHE = Join-Path $taskTemp "feedback-cache"
$env:MOMO_QA_EVIDENCE = Join-Path $taskTemp "feedback-evidence"
node scripts/test-agent-action-validation-feedback.mjs
node scripts/test-agent-design-validation-rules.mjs
# 指定回归用 --family=agent --skip-build 加各完整测试文件名，避免额外家族。
# bundle-check 使用独立 MOMO_QA_CACHE / MOMO_QA_EVIDENCE；详见 summary.json。
```

截图已人工查看：[云白](parameter-error-light.png)、[深空蓝](parameter-error-dark.png)、[深邃黑](parameter-error-black.png)、[700×900 窄窗口](parameter-error-narrow.png)。原控件位置/主题样式未改，详细记录默认折叠，窄窗口页面无横向溢出。

需主仓/沙箱外补验：主仓合并后的整套回归；原生桌面及真实模型 T22 重跑，确认真实模型在原因提示后修正字段并沿原保存/渲染交付。本任务未调用付费模型、真实网络/显卡/ComfyUI/OCR/Python，未启动或重启 MOMO，未改 Rust/依赖/用户数据。

## 系统提示逐字差异

仅 AGENT_SYSTEM 中四比例品牌排版的一行改变，其他提示逐字不变。

修改前：

```text
四比例品牌排版（3:1、16:9、2:3、2:5）先调用canvas.read_design_context，读当前画布真实Logo/主图和已安装字体，再用同一workflow create附加design:{contextHandle:"本轮返回句柄",input:{requiredCopy:[{id:"brand",text:"用户或选中原稿的逐字文案",minFontSizePx:24}],sourceAssetIds:[{id:"真实Logo资产ID",role:"logo"},{id:"真实主图资产ID",role:"image"}],variants:[{id:"wide3",width:1800,height:600,safePx:30,bleedPx:0},{id:"wide16",width:1600,height:900,safePx:45,bleedPx:0},{id:"portrait3",width:1000,height:1500,safePx:50,bleedPx:0},{id:"portrait5",width:800,height:2000,safePx:40,bleedPx:0}],fontPostScriptNames:["本轮真实字体名称"],fixture:false}}。所有必备原文逐条保留，字号和尺寸可按用户要求在安全范围自主决定；样稿fixture=true时必须把真实fixtureLabel列入文案。只传以上字段，不传磁盘路径、模型、预算或自称已获授权。无需用户选择布局/工位/字体参数；确实缺Logo、主图或必备原文才问。实际执行会冻结来源、生成布局并CPU渲染、保存PNG和可编辑图层到画布与图库；只拿到JSON不能声称设计已完成。已有design任务用原continue续接交付，不另建或重复生图。
```

修改后：

```text
四比例品牌排版（3:1、16:9、2:3、2:5）先调用canvas.read_design_context，读当前画布真实Logo/主图和已安装字体，再用同一workflow create附加design:{contextHandle:"本轮返回句柄",input:{requiredCopy:[{id:"brand",text:"用户或选中原稿的逐字文案",minFontSizePx:24}],sourceAssetIds:[{id:"真实Logo资产ID",role:"logo"},{id:"真实主图资产ID",role:"image"}],variants:[{id:"wide3",width:1800,height:600,safePx:30,bleedPx:0},{id:"wide16",width:1600,height:900,safePx:45,bleedPx:0},{id:"portrait3",width:1000,height:1500,safePx:50,bleedPx:0},{id:"portrait5",width:800,height:2000,safePx:40,bleedPx:0}],fontPostScriptNames:["本轮真实字体名称"],fixture:false}}。仅当用户明确说明是样稿/测试稿时改为fixture:true,fixtureLabel:"与 requiredCopy 中样稿标识那条 text 逐字相同"，该标识原文必须来自本轮用户或选中原稿；非样稿写fixture:false且不带fixtureLabel。所有必备原文逐条保留，字号和尺寸可按用户要求在安全范围自主决定。只传以上字段，不传磁盘路径、模型、预算或自称已获授权。无需用户选择布局/工位/字体参数；确实缺Logo、主图或必备原文才问。实际执行会冻结来源、生成布局并CPU渲染、保存PNG和可编辑图层到画布与图库；只拿到JSON不能声称设计已完成。已有design任务用原continue续接交付，不另建或重复生图。
```

## 临时目录清理

递归清理本轮生成的 9 个构建/测试缓存目录时，自动审批返回 `blocked by policy`，命令未执行。未改用其他工具、命令或权限模式绕过，释放 0 字节；原始只读夹具、node_modules 和生成缓存均保留。详见 cleanup.json。
