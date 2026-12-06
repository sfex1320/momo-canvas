# nano-banana-2.1 只读代码调查

## 已确定的根因

Grsai 图片卡绑定自定义协议 `custom:-ftNML`。主协调提供的只读脱敏协议快照 `../protocols-redacted.json` 中，提交地址为 `{{baseUrl}}/v1/api/generate`，body 写死 `"aspectRatio":"1:1","imageSize":"1K"`；没有 `{{aspect}}` 与 `{{resolution}}` 占位符。这会把界面选择的 `16:9 / 4K` 丢弃，始终发送 `1:1 / 1K`。不是因为用户没把尺寸写进提示词，也不是 nano-banana-2.1 家族识别失败。

## 调用链与代码证据

- `src/core/modelMeta.ts:92–102`：模型名含 banana 即识别为 banana 家族，nano-banana-2.1 正常命中。
- `src/modules/canvas/GenConfigPanel.tsx:737–761`：Banana 参数浮层直接列出比例与 1K/2K/4K，747 写 `data.aspect`，757 写 `data.resolution`。此处不核验自定义协议实际是否接收。
- `src/core/imageAutoSize.ts:10–15`：明确比例的 banana 节点返回 `{aspect:data.aspect}`。
- `src/core/runner.ts:892–923`：执行时保留该 aspect，banana 的 resolution 取 data.resolution。UI→runner 这段未丢参。
- `src/core/services/imageGen.ts:447–481`：genCustom 为模板准备 `aspect`、`resolution`、`size`，但不会覆盖模板写死的字段。
- `src/core/services/customProto.ts:75–84,104`：render 只替换占位符，常量 `1:1` 与 `1K` 原样送出。
- `src/core/modelCards.ts:5–24`：选模型只更换卡片 model，protocol 沿用角色槽。`grsaiGptRoute` 只为 GPT 改路由，不影响 Banana。
- `src/core/stores/settingsStore.ts:173–177,200–239`：历史 Grsai 协议仅改显示名；已绑定 custom 的槽不自动换绑。`src/core/protoPresets.ts` 无 Grsai Banana 预设；`providerPresets.ts:266–275` 的当前 Grsai 推荐项只列 GPT/OpenAI。因此旧自定义请求常量持续生效。

## 为什么软件未提示输出不达 4K

`imageGen.ts:479–482` 只有模板含 `{{size}}` 或 `{{resolution}}` 才填写 requestedSize/requestedResolution。该模板写死参数，使诊断 requestSpec 为 `{}`。`runner.ts:975` 调 imageSizeNotice 时没有请求目标；`imageInfo.ts:12–21` 的 minEdge 因无 resolution 为 0，故不报低于 4K。此处还有 UI 与实际发送参数脱节、结果核验漏报两层问题。

`imageTierControls.ts:15–23` 已对缺占位符的模板隐藏快捷档位，但 Banana 参数浮层直接渲染，未复用该能力边界。

## 离线复现

执行 `node work/agent-runs/20261116-grsai-banana21-audit/code/offline-audit.mjs`，exit 0。运行真实 generateImage/genCustom、resolveImageSize、imageFamily，以及从真实 customProto.ts AST 提取的 render/isBlank；仅请求边界与图片响应打桩。使用实际脱敏协议模板、假域名、空凭据，禁用 global fetch，所有临时路径在本目录；未发网络/付费请求，未修改用户配置或源码。

两组输入均保存 `{aspect:"16:9",resolution:"4K"}`：
1. 提示词无尺寸。
2. 提示词加 `16:9，4K`。

两组实际渲染 body 均为 `aspectRatio:"1:1",imageSize:"1K"`，prepared vars 却为 `aspect:"16:9",resolution:"4K",size:"3840x2160"`，diagnosticSpec 均为 `{}`。证据：offline-result.json 与 offline-audit.log。

## 费用范围

本项目 `pricing.ts` 为人民币估算，并非 Grsai 积分账单。仓库未发现 Grsai 2400 积分计价逻辑。默认表 key `banana` 是 startsWith 前缀匹配，nano-banana-2.1 不匹配，用户未配置覆盖时本地估算为 0；这一事实不代表服务商免费。该模型真实积分、1K/4K价差由主协调核对官方资料/账单，不能从本地估算断言。

## 若用户决定修复，最小范围

1. 将该 Grsai Banana 协议的 aspectRatio/imageSize 接到节点参数，处理 auto/缺省值，保留当前接口与鉴权、输出解析，验证官方允许值；用户的已存协议需要受控更新，单改源码新预设不会改变旧绑定。
2. 参数浮层复用自定义协议实际消费能力；避免可选参数根本不发送仍呈现可用。
3. 结果诊断保留用户请求目标与实际发送规格，明确识别“选择4K却发1K/未接参”，不能仅靠占位符存在性；验证低分辨率结果提醒。
4. 用离线请求捕获检查 16:9/4K、auto、无参考与有参考，确保零真实生图。真实模型验收另按用户授权。

本轮仅调查，无任何功能修复。